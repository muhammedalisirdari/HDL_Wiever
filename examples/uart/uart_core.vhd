--------------------------------------------------------------------------------
-- uart_core : 8N1 UART with AXI-Stream style byte interfaces
--------------------------------------------------------------------------------
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;
use work.soc_pkg.all;

entity uart_core is
  generic (
    G_CLK_HZ : natural;          -- input clock frequency
    G_BAUD   : natural := BAUD   -- used when baud_div = 0
  );
  port (
    clk           : in  std_logic;
    rst           : in  std_logic;
    baud_div      : in  unsigned(15 downto 0);  -- clocks per 16x tick, 0 = default
    rxd           : in  std_logic;
    txd           : out std_logic;
    -- received bytes
    m_axis_tdata  : out std_logic_vector(7 downto 0);
    m_axis_tvalid : out std_logic;
    m_axis_tready : in  std_logic;
    -- bytes to send
    s_axis_tdata  : in  std_logic_vector(7 downto 0);
    s_axis_tvalid : in  std_logic;
    s_axis_tready : out std_logic;
    status        : out uart_status_t;
    rx_break      : out std_logic               -- line held low for a whole frame
  );
end entity uart_core;

architecture rtl of uart_core is

  constant C_DEFAULT_DIV : natural := G_CLK_HZ / (G_BAUD * 16);

  signal tick      : std_logic;
  signal tick_cnt  : unsigned(15 downto 0);
  signal div_i     : unsigned(15 downto 0);
  signal tx_busy   : std_logic;
  signal rx_data   : std_logic_vector(7 downto 0);
  signal rx_valid  : std_logic;
  signal frame_err : std_logic;

  component uart_tx is
    port (
      clk   : in  std_logic;
      rst   : in  std_logic;
      tick  : in  std_logic;   -- 16x baud tick
      data  : in  std_logic_vector(7 downto 0);
      start : in  std_logic;
      busy  : out std_logic;
      txd   : out std_logic
    );
  end component;

begin

  div_i <= to_unsigned(C_DEFAULT_DIV, 16) when baud_div = 0 else baud_div;

  -- 16x oversampling tick generator
  p_baud : process (clk)
  begin
    if rising_edge(clk) then
      if rst = '1' then
        tick_cnt <= (others => '0');
        tick     <= '0';
      elsif tick_cnt = div_i - 1 then
        tick_cnt <= (others => '0');
        tick     <= '1';
      else
        tick_cnt <= tick_cnt + 1;
        tick     <= '0';
      end if;
    end if;
  end process p_baud;

  u_tx : uart_tx
    port map (
      clk   => clk,
      rst   => rst,
      tick  => tick,
      data  => s_axis_tdata(7 downto 0),
      start => s_axis_tvalid,
      busy  => tx_busy,
      txd   => txd
    );

  -- direct entity instantiation with positional association
  u_rx : entity work.uart_rx
    generic map (16)
    port map (clk, rst, tick, rxd, rx_data, rx_valid, frame_err, rx_break);

  s_axis_tready <= not tx_busy;
  m_axis_tdata  <= rx_data;
  m_axis_tvalid <= rx_valid;

  status.busy      <= tx_busy;
  status.frame_err <= frame_err;
  status.overrun   <= rx_valid and not m_axis_tready;

end architecture rtl;
