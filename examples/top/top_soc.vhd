--------------------------------------------------------------------------------
-- top_soc : UART -> FIR stream path -> UART, configured over AXI-Lite.
-- Hand-written top level (no HDL Designer), mixes association styles on purpose.
--------------------------------------------------------------------------------
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;
library work;
use work.soc_pkg.all;

entity top_soc is
  generic (
    G_SIM       : boolean := false;  -- shorten the reset stretcher in simulation
    G_LED_COUNT : natural := 4       -- number of status LEDs
  );
  port (
    -- clock / reset
    sys_clk_p     : in  std_logic;   -- 200 MHz board oscillator (P)
    sys_clk_n     : in  std_logic;   -- 200 MHz board oscillator (N)
    ext_rst_n     : in  std_logic;   -- push button, active low
    -- AXI-Lite slave (host bridge)
    s_axi_awaddr  : in  std_logic_vector(REG_ADDR_W-1 downto 0);
    s_axi_awvalid : in  std_logic;
    s_axi_awready : out std_logic;
    s_axi_wdata   : in  std_logic_vector(AXI_DATA_W-1 downto 0);
    s_axi_wstrb   : in  std_logic_vector(AXI_DATA_W/8-1 downto 0);
    s_axi_wvalid  : in  std_logic;
    s_axi_wready  : out std_logic;
    s_axi_bresp   : out std_logic_vector(1 downto 0);
    s_axi_bvalid  : out std_logic;
    s_axi_bready  : in  std_logic;
    s_axi_araddr  : in  std_logic_vector(REG_ADDR_W-1 downto 0);
    s_axi_arvalid : in  std_logic;
    s_axi_arready : out std_logic;
    s_axi_rdata   : out std_logic_vector(AXI_DATA_W-1 downto 0);
    s_axi_rresp   : out std_logic_vector(1 downto 0);
    s_axi_rvalid  : out std_logic;
    s_axi_rready  : in  std_logic;
    -- UART
    uart_rxd      : in  std_logic;   -- from the USB-UART bridge
    uart_txd      : out std_logic;   -- to the USB-UART bridge
    -- status
    led           : out std_logic_vector(G_LED_COUNT-1 downto 0)
  );
end entity top_soc;

architecture rtl of top_soc is

  component clk_rst_gen is
    generic (G_SIM : boolean := false);
    port (
      clk_in_p  : in  std_logic;
      clk_in_n  : in  std_logic;
      ext_rst_n : in  std_logic;
      clk_sys   : out std_logic;
      rst_sys   : out std_logic;
      rst_sys_n : out std_logic;
      locked    : out std_logic
    );
  end component clk_rst_gen;

  -- NOTE: the entity also has a 'bypass' input with a default value
  component stream_path is
    generic (
      G_DATA_W   : natural := DATA_W;
      G_NUM_TAPS : natural := NUM_TAPS
    );
    port (
      aclk          : in  std_logic;
      aresetn       : in  std_logic;
      enable        : in  std_logic;
      coefs         : in  coef_array_t;
      s_axis_tdata  : in  std_logic_vector(G_DATA_W-1 downto 0);
      s_axis_tvalid : in  std_logic;
      s_axis_tready : out std_logic;
      m_axis_tdata  : out std_logic_vector(G_DATA_W-1 downto 0);
      m_axis_tvalid : out std_logic;
      m_axis_tready : in  std_logic;
      sample_count  : out unsigned(15 downto 0)
    );
  end component;

  component uart_core is
    generic (
      G_CLK_HZ : natural;
      G_BAUD   : natural := BAUD
    );
    port (
      clk           : in  std_logic;
      rst           : in  std_logic;
      baud_div      : in  unsigned(15 downto 0);
      rxd           : in  std_logic;
      txd           : out std_logic;
      m_axis_tdata  : out std_logic_vector(7 downto 0);
      m_axis_tvalid : out std_logic;
      m_axis_tready : in  std_logic;
      s_axis_tdata  : in  std_logic_vector(7 downto 0);
      s_axis_tvalid : in  std_logic;
      s_axis_tready : out std_logic;
      status        : out uart_status_t;
      rx_break      : out std_logic
    );
  end component;

  -- Xilinx ILA IP core: generated netlist, not part of the sources -> black box
  component ila_0
    port (
      clk     : in  std_logic;
      probe0  : in  std_logic_vector(7 downto 0);
      probe1  : in  std_logic_vector(0 downto 0);
      probe2  : in  std_logic_vector(3 downto 0);
      trig_out : out std_logic
    );
  end component;

  signal clk_sys       : std_logic;  -- 100 MHz system clock
  signal rst_sys       : std_logic;  -- synchronous reset, active high
  signal rst_sys_n     : std_logic;  -- synchronous reset, active low
  signal mmcm_locked   : std_logic;

  signal ctrl_enable   : std_logic;
  signal ctrl_loopback : std_logic;
  signal coefs         : coef_array_t;
  signal baud_div      : std_logic_vector(15 downto 0);
  signal uart_status   : uart_status_t;
  signal sample_count  : unsigned(15 downto 0);
  signal irq           : std_logic;

  signal rx_tdata, tx_tdata, fir_tdata    : std_logic_vector(DATA_W-1 downto 0);
  signal rx_tvalid, tx_tvalid, fir_tvalid : std_logic;
  signal rx_tready, tx_tready, fir_tready : std_logic;

  signal heartbeat_cnt : unsigned(26 downto 0);
  signal heartbeat     : std_logic;
  signal spare_dbg     : std_logic;  -- left over from bring-up, unused

begin

  -- positional association
  u_clk_rst : clk_rst_gen
    generic map (G_SIM)
    port map (sys_clk_p, sys_clk_n, ext_rst_n, clk_sys, rst_sys, rst_sys_n, mmcm_locked);

  -- direct entity instantiation
  u_regs : entity work.axil_regs(rtl)
    generic map (
      G_ADDR_W   => REG_ADDR_W,
      G_NUM_REGS => 8
    )
    port map (
      s_axi_aclk    => clk_sys,
      s_axi_aresetn => rst_sys_n,
      s_axi_awaddr  => s_axi_awaddr,
      s_axi_awvalid => s_axi_awvalid,
      s_axi_awready => s_axi_awready,
      s_axi_wdata   => s_axi_wdata,
      s_axi_wstrb   => s_axi_wstrb,
      s_axi_wvalid  => s_axi_wvalid,
      s_axi_wready  => s_axi_wready,
      s_axi_bresp   => s_axi_bresp,
      s_axi_bvalid  => s_axi_bvalid,
      s_axi_bready  => s_axi_bready,
      s_axi_araddr  => s_axi_araddr,
      s_axi_arvalid => s_axi_arvalid,
      s_axi_arready => s_axi_arready,
      s_axi_rdata   => s_axi_rdata,
      s_axi_rresp   => s_axi_rresp,
      s_axi_rvalid  => s_axi_rvalid,
      s_axi_rready  => s_axi_rready,
      ctrl_enable   => ctrl_enable,
      ctrl_loopback => ctrl_loopback,
      coefs         => coefs,
      baud_div      => baud_div,
      status_busy   => uart_status.busy,                -- record field
      status_err    => uart_status.frame_err,
      sample_count  => std_logic_vector(sample_count),  -- conversion function
      test_mode     => '0',                             -- tied to a constant
      irq           => irq
    );

  u_stream : stream_path
    generic map (
      G_DATA_W   => DATA_W,
      G_NUM_TAPS => NUM_TAPS
    )
    port map (
      aclk          => clk_sys,
      aresetn       => rst_sys_n,
      enable        => ctrl_enable,
      coefs         => coefs,
      s_axis_tdata  => rx_tdata,
      s_axis_tvalid => rx_tvalid,
      s_axis_tready => rx_tready,
      m_axis_tdata  => fir_tdata,
      m_axis_tvalid => fir_tvalid,
      m_axis_tready => fir_tready,
      sample_count  => sample_count
    );

  u_uart : uart_core
    generic map (G_CLK_HZ => CLK_FREQ_HZ)   -- G_BAUD keeps its default
    port map (
      clk           => clk_sys,
      rst           => rst_sys,
      baud_div      => unsigned(baud_div),
      rxd           => uart_rxd,
      txd           => uart_txd,
      m_axis_tdata  => rx_tdata,
      m_axis_tvalid => rx_tvalid,
      m_axis_tready => rx_tready,
      s_axis_tdata  => tx_tdata,
      s_axis_tvalid => tx_tvalid,
      s_axis_tready => tx_tready,
      status        => uart_status,
      rx_break      => open
    );

  -- debug core (missing IP -> black box)
  u_ila : ila_0
    port map (
      clk       => clk_sys,
      probe0    => rx_tdata(7 downto 0),   -- slice
      probe1(0) => rx_tvalid,              -- partial formal
      probe2    => (others => '0'),        -- constant aggregate
      trig_out  => open
    );

  -- loopback mux (glue logic)
  tx_tdata   <= rx_tdata  when ctrl_loopback = '1' else fir_tdata;
  tx_tvalid  <= rx_tvalid when ctrl_loopback = '1' else fir_tvalid;
  fir_tready <= tx_tready and not ctrl_loopback;

  -- heartbeat counter
  p_heartbeat : process (clk_sys)
  begin
    if rising_edge(clk_sys) then
      if rst_sys = '1' then
        heartbeat_cnt <= (others => '0');
      else
        heartbeat_cnt <= heartbeat_cnt + 1;
      end if;
    end if;
  end process p_heartbeat;

  heartbeat <= heartbeat_cnt(heartbeat_cnt'high);

  -- status LEDs
  led(0) <= heartbeat;
  led(1) <= mmcm_locked;
  led(2) <= uart_status.frame_err;
  led(G_LED_COUNT-1 downto 3) <= (others => irq);

end architecture rtl;
