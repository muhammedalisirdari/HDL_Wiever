--------------------------------------------------------------------------------
-- fir_tap : one systolic FIR cell (delay + multiply-accumulate)
--------------------------------------------------------------------------------
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity fir_tap is
  generic (
    G_DATA_W : natural := 8;
    G_COEF_W : natural := 8;
    G_ACC_W  : natural := 18
  );
  port (
    clk     : in  std_logic;
    rst_n   : in  std_logic;
    ce      : in  std_logic;                                  -- clock enable
    din     : in  std_logic_vector(G_DATA_W-1 downto 0);      -- sample in
    dout    : out std_logic_vector(G_DATA_W-1 downto 0);      -- delayed sample
    coef    : in  std_logic_vector(G_COEF_W-1 downto 0);
    acc_in  : in  signed(G_ACC_W-1 downto 0);
    acc_out : out signed(G_ACC_W-1 downto 0);
    vin     : in  std_logic;
    vout    : out std_logic
  );
end entity fir_tap;

architecture rtl of fir_tap is
  signal dly   : std_logic_vector(G_DATA_W-1 downto 0);
  signal prod  : signed(G_DATA_W+G_COEF_W-1 downto 0);
  signal acc_r : signed(G_ACC_W-1 downto 0);
  signal v_r   : std_logic;
begin

  prod <= signed(dly) * signed(coef);

  p_mac : process (clk)
  begin
    if rising_edge(clk) then
      if rst_n = '0' then
        dly   <= (others => '0');
        acc_r <= (others => '0');
        v_r   <= '0';
      elsif ce = '1' then
        dly   <= din;
        acc_r <= acc_in + resize(prod, G_ACC_W);
        v_r   <= vin;
      end if;
    end if;
  end process p_mac;

  dout    <= dly;
  acc_out <= acc_r;
  vout    <= v_r;

end architecture rtl;
