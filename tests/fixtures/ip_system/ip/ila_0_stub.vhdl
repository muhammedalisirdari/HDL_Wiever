-- Synthesis stub in the form written for IP cores (write_vhdl -mode synth_stub)
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity ila_0 is
  Port ( 
    clk : in STD_LOGIC;
    probe0 : in STD_LOGIC_VECTOR ( 31 downto 0 );
    probe1 : in STD_LOGIC_VECTOR ( 0 downto 0 );
    probe2 : in STD_LOGIC_VECTOR ( 0 downto 0 )
  );

end ila_0;

architecture stub of ila_0 is
attribute syn_black_box : boolean;
attribute black_box_pad_pin : string;
attribute syn_black_box of stub : architecture is true;
attribute black_box_pad_pin of stub : architecture is "clk,probe0,probe1,probe2";
attribute X_CORE_INFO : string;
attribute X_CORE_INFO of stub : architecture is "ila_0";
begin
end;
