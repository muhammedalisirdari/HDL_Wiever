--------------------------------------------------------------------------------
-- uart_tx : 8N1 transmitter, driven by a 16x baud tick
--------------------------------------------------------------------------------
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity uart_tx is
  port (
    clk   : in  std_logic;
    rst   : in  std_logic;
    tick  : in  std_logic;                     -- 16x baud tick
    data  : in  std_logic_vector(7 downto 0);  -- byte to send
    start : in  std_logic;                     -- load data and start a frame
    busy  : out std_logic;
    txd   : out std_logic
  );
end entity uart_tx;

architecture rtl of uart_tx is
  type state_t is (IDLE, START_BIT, DATA_BITS, STOP_BIT);
  signal state   : state_t;
  signal shreg   : std_logic_vector(7 downto 0);
  signal bit_cnt : unsigned(2 downto 0);
  signal os_cnt  : unsigned(3 downto 0);
begin

  p_fsm : process (clk)
  begin
    if rising_edge(clk) then
      if rst = '1' then
        state <= IDLE;
        txd   <= '1';
      else
        case state is
          when IDLE =>
            txd <= '1';
            if start = '1' then
              shreg  <= data;
              os_cnt <= (others => '0');
              state  <= START_BIT;
            end if;
          when START_BIT =>
            txd <= '0';
            if tick = '1' then
              os_cnt <= os_cnt + 1;
              if os_cnt = 15 then
                bit_cnt <= (others => '0');
                state   <= DATA_BITS;
              end if;
            end if;
          when DATA_BITS =>
            txd <= shreg(0);
            if tick = '1' then
              os_cnt <= os_cnt + 1;
              if os_cnt = 15 then
                shreg <= '0' & shreg(7 downto 1);
                if bit_cnt = 7 then
                  state <= STOP_BIT;
                end if;
                bit_cnt <= bit_cnt + 1;
              end if;
            end if;
          when STOP_BIT =>
            txd <= '1';
            if tick = '1' then
              os_cnt <= os_cnt + 1;
              if os_cnt = 15 then
                state <= IDLE;
              end if;
            end if;
        end case;
      end if;
    end if;
  end process p_fsm;

  busy <= '0' when state = IDLE else '1';

end architecture rtl;
