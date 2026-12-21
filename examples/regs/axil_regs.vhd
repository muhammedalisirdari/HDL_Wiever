--------------------------------------------------------------------------------
-- axil_regs : AXI4-Lite register bank
--   0x00 CTRL     [0] enable  [1] loopback
--   0x04 BAUD_DIV [15:0]
--   0x08 STATUS   [0] uart busy  [1] frame error (read only)
--   0x0C COUNT    [15:0] processed samples (read only)
--   0x10..       FIR coefficients
--------------------------------------------------------------------------------
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;
use work.soc_pkg.all;

entity axil_regs is
  generic (
    G_ADDR_W   : natural := 6;   -- byte address width
    G_NUM_REGS : natural := 8    -- implemented 32-bit registers
  );
  port (
    s_axi_aclk    : in  std_logic;
    s_axi_aresetn : in  std_logic;
    s_axi_awaddr  : in  std_logic_vector(G_ADDR_W-1 downto 0);
    s_axi_awvalid : in  std_logic;
    s_axi_awready : out std_logic;
    s_axi_wdata   : in  axil_data_t;
    s_axi_wstrb   : in  std_logic_vector(AXI_DATA_W/8-1 downto 0);
    s_axi_wvalid  : in  std_logic;
    s_axi_wready  : out std_logic;
    s_axi_bresp   : out std_logic_vector(1 downto 0);
    s_axi_bvalid  : out std_logic;
    s_axi_bready  : in  std_logic;
    s_axi_araddr  : in  std_logic_vector(G_ADDR_W-1 downto 0);
    s_axi_arvalid : in  std_logic;
    s_axi_arready : out std_logic;
    s_axi_rdata   : out axil_data_t;
    s_axi_rresp   : out std_logic_vector(1 downto 0);
    s_axi_rvalid  : out std_logic;
    s_axi_rready  : in  std_logic;
    -- register outputs
    ctrl_enable   : out std_logic;
    ctrl_loopback : out std_logic;
    coefs         : out coef_array_t;
    baud_div      : out std_logic_vector(15 downto 0);
    -- register inputs
    status_busy   : in  std_logic;
    status_err    : in  std_logic;
    sample_count  : in  std_logic_vector(15 downto 0);
    test_mode     : in  std_logic := '0';  -- forces CTRL to reset value
    irq           : out std_logic          -- frame error interrupt
  );
end entity axil_regs;

architecture rtl of axil_regs is

  constant C_IDX_W : natural := clog2(G_NUM_REGS);

  type reg_array_t is array (0 to G_NUM_REGS-1) of axil_data_t;
  signal regs : reg_array_t;

  signal aw_hs, w_hs   : std_logic;
  signal awready_i     : std_logic;
  signal wready_i      : std_logic;
  signal bvalid_i      : std_logic;
  signal arready_i     : std_logic;
  signal rvalid_i      : std_logic;
  signal rdata_i       : axil_data_t;
  signal wr_idx, rd_idx : unsigned(C_IDX_W-1 downto 0);
  signal err_d         : std_logic;

begin

  wr_idx <= unsigned(s_axi_awaddr(C_IDX_W+1 downto 2));
  rd_idx <= unsigned(s_axi_araddr(C_IDX_W+1 downto 2));
  aw_hs  <= s_axi_awvalid and awready_i;
  w_hs   <= s_axi_wvalid and wready_i;

  -- write channel
  p_write : process (s_axi_aclk)
  begin
    if rising_edge(s_axi_aclk) then
      if s_axi_aresetn = '0' then
        awready_i <= '0';
        wready_i  <= '0';
        bvalid_i  <= '0';
        regs      <= (others => (others => '0'));
      else
        awready_i <= s_axi_awvalid and s_axi_wvalid and not awready_i;
        wready_i  <= s_axi_awvalid and s_axi_wvalid and not wready_i;
        if aw_hs = '1' and w_hs = '1' then
          for b in 0 to AXI_DATA_W/8-1 loop
            if s_axi_wstrb(b) = '1' then
              regs(to_integer(wr_idx))(8*b+7 downto 8*b) <= s_axi_wdata(8*b+7 downto 8*b);
            end if;
          end loop;
          bvalid_i <= '1';
        elsif s_axi_bready = '1' then
          bvalid_i <= '0';
        end if;
        if test_mode = '1' then
          regs(0) <= (others => '0');
        end if;
      end if;
    end if;
  end process p_write;

  -- read channel
  p_read : process (s_axi_aclk)
  begin
    if rising_edge(s_axi_aclk) then
      if s_axi_aresetn = '0' then
        arready_i <= '0';
        rvalid_i  <= '0';
        rdata_i   <= (others => '0');
      else
        arready_i <= s_axi_arvalid and not arready_i;
        if s_axi_arvalid = '1' and arready_i = '1' then
          rvalid_i <= '1';
          case to_integer(rd_idx) is
            when 2      => rdata_i <= (0 => status_busy, 1 => status_err, others => '0');
            when 3      => rdata_i <= x"0000" & sample_count;
            when others => rdata_i <= regs(to_integer(rd_idx));
          end case;
        elsif s_axi_rready = '1' then
          rvalid_i <= '0';
        end if;
      end if;
    end if;
  end process p_read;

  -- frame error interrupt (rising edge)
  p_irq : process (s_axi_aclk)
  begin
    if rising_edge(s_axi_aclk) then
      err_d <= status_err;
      irq   <= status_err and not err_d;
    end if;
  end process p_irq;

  g_coef : for i in 0 to NUM_TAPS-1 generate
    coefs(i) <= regs(4 + i)(COEF_W-1 downto 0);
  end generate g_coef;

  s_axi_awready <= awready_i;
  s_axi_wready  <= wready_i;
  s_axi_bvalid  <= bvalid_i;
  s_axi_bresp   <= "00";
  s_axi_arready <= arready_i;
  s_axi_rvalid  <= rvalid_i;
  s_axi_rdata   <= rdata_i;
  s_axi_rresp   <= "00";

  ctrl_enable   <= regs(0)(0);
  ctrl_loopback <= regs(0)(1);
  baud_div      <= regs(1)(15 downto 0);

end architecture rtl;
