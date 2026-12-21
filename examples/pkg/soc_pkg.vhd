--------------------------------------------------------------------------------
-- soc_pkg : shared constants and types of the example SoC
--------------------------------------------------------------------------------
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

package soc_pkg is
  -- clocking
  constant CLK_FREQ_HZ : natural := 100_000_000;  -- system clock after the MMCM
  constant BAUD        : natural := 115_200;      -- default UART baud rate

  -- data path
  constant DATA_W      : natural := 8;            -- stream sample width (UART byte)
  constant COEF_W      : natural := 8;            -- FIR coefficient width
  constant NUM_TAPS    : natural := 4;            -- FIR taps

  -- register interface
  constant AXI_DATA_W  : natural := 32;
  constant REG_ADDR_W  : natural := 6;

  subtype axil_data_t is std_logic_vector(AXI_DATA_W-1 downto 0);
  subtype coef_t is std_logic_vector(COEF_W-1 downto 0);
  type coef_array_t is array (0 to NUM_TAPS-1) of coef_t;

  type uart_status_t is record
    busy      : std_logic;
    frame_err : std_logic;
    overrun   : std_logic;
  end record uart_status_t;

  -- deferred constant (value in the package body)
  constant VERSION : natural;

  function clog2 (n : natural) return natural;
end package soc_pkg;

package body soc_pkg is
  constant VERSION : natural := 16#0102#;

  function clog2 (n : natural) return natural is
    variable r : natural := 0;
    variable v : natural := 1;
  begin
    while v < n loop
      v := v * 2;
      r := r + 1;
    end loop;
    return r;
  end function clog2;
end package body soc_pkg;
