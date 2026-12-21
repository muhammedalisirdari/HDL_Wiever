--------------------------------------------------------------------------------
-- clk_rst_gen : MMCM (clk_wiz IP) + reset synchronizer / stretcher
--------------------------------------------------------------------------------
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity clk_rst_gen is
  generic (
    G_SIM : boolean := false  -- short reset stretch for simulation
  );
  port (
    clk_in_p  : in  std_logic;  -- differential input clock (P)
    clk_in_n  : in  std_logic;  -- differential input clock (N)
    ext_rst_n : in  std_logic;  -- asynchronous external reset, active low
    clk_sys   : out std_logic;  -- 100 MHz system clock
    rst_sys   : out std_logic;  -- synchronous reset, active high
    rst_sys_n : out std_logic;  -- synchronous reset, active low
    locked    : out std_logic   -- MMCM lock indicator
  );
end entity clk_rst_gen;

architecture rtl of clk_rst_gen is

  -- Vivado clocking wizard IP (no VHDL source in the project)
  component clk_wiz_0
    port (
      clk_in1_p : in  std_logic;
      clk_in1_n : in  std_logic;
      reset     : in  std_logic;
      clk_out1  : out std_logic;
      locked    : out std_logic
    );
  end component;

  signal ext_rst  : std_logic;
  signal clk_out  : std_logic;
  signal mmcm_lck : std_logic;
  signal rst_meta : std_logic;
  signal rst_sync : std_logic;
  signal rst_i    : std_logic;

begin

  ext_rst <= not ext_rst_n;

  u_mmcm : clk_wiz_0
    port map (
      clk_in1_p => clk_in_p,
      clk_in1_n => clk_in_n,
      reset     => ext_rst,
      clk_out1  => clk_out,
      locked    => mmcm_lck
    );

  -- 2-FF reset synchronizer, asynchronously asserted while the MMCM is unlocked
  p_rst_sync : process (clk_out, mmcm_lck)
  begin
    if mmcm_lck = '0' then
      rst_meta <= '1';
      rst_sync <= '1';
    elsif rising_edge(clk_out) then
      rst_meta <= '0';
      rst_sync <= rst_meta;
    end if;
  end process p_rst_sync;

  g_sim : if G_SIM generate
    rst_i <= rst_sync;
  end generate g_sim;

  g_hw : if not G_SIM generate
    signal stretch_cnt : unsigned(9 downto 0);
  begin
    p_stretch : process (clk_out)
    begin
      if rising_edge(clk_out) then
        if rst_sync = '1' then
          stretch_cnt <= (others => '0');
          rst_i       <= '1';
        elsif stretch_cnt /= (stretch_cnt'range => '1') then
          stretch_cnt <= stretch_cnt + 1;
        else
          rst_i <= '0';
        end if;
      end if;
    end process p_stretch;
  end generate g_hw;

  clk_sys   <= clk_out;
  rst_sys   <= rst_i;
  rst_sys_n <= not rst_i;
  locked    <= mmcm_lck;

end architecture rtl;
