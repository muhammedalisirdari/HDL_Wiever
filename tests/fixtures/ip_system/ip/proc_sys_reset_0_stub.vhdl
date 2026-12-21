-- Synthesis stub in the form written for IP cores (write_vhdl -mode synth_stub)
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity proc_sys_reset_0 is
  Port ( 
    slowest_sync_clk : in STD_LOGIC;
    ext_reset_in : in STD_LOGIC;
    aux_reset_in : in STD_LOGIC;
    mb_debug_sys_rst : in STD_LOGIC;
    dcm_locked : in STD_LOGIC;
    mb_reset : out STD_LOGIC;
    bus_struct_reset : out STD_LOGIC_VECTOR ( 0 downto 0 );
    peripheral_reset : out STD_LOGIC_VECTOR ( 0 downto 0 );
    interconnect_aresetn : out STD_LOGIC_VECTOR ( 0 downto 0 );
    peripheral_aresetn : out STD_LOGIC_VECTOR ( 0 downto 0 )
  );

end proc_sys_reset_0;

architecture stub of proc_sys_reset_0 is
attribute syn_black_box : boolean;
attribute black_box_pad_pin : string;
attribute syn_black_box of stub : architecture is true;
attribute black_box_pad_pin of stub : architecture is "slowest_sync_clk,ext_reset_in,aux_reset_in,mb_debug_sys_rst,dcm_locked,mb_reset,bus_struct_reset,peripheral_reset,interconnect_aresetn,peripheral_aresetn";
attribute X_CORE_INFO : string;
attribute X_CORE_INFO of stub : architecture is "proc_sys_reset_0";
begin
end;
