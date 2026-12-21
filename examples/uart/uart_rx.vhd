--------------------------------------------------------------------------------
-- uart_rx : 8N1 receiver with 16x oversampling and break detection
--------------------------------------------------------------------------------
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity uart_rx is
  generic (
    G_OVERSAMPLE : positive := 16  -- ticks per bit
  );
  port (
    clk       : in  std_logic;
    rst       : in  std_logic;
    tick      : in  std_logic;
    rxd       : in  std_logic;                     -- serial input (asynchronous)
    data      : out std_logic_vector(7 downto 0);
    valid     : out std_logic;                     -- one clock pulse per byte
    frame_err : out std_logic;                     -- stop bit was low
    brk       : out std_logic                      -- break condition
  );
end entity uart_rx;

architecture rtl of uart_rx is
  type state_t is (IDLE, START_BIT, DATA_BITS, STOP_BIT);
  signal state    : state_t;
  signal rxd_sync : std_logic_vector(2 downto 0);  -- metastability filter
  signal os_cnt   : unsigned(3 downto 0);
  signal bit_cnt  : unsigned(2 downto 0);
  signal shreg    : std_logic_vector(7 downto 0);
  signal low_cnt  : unsigned(7 downto 0);
begin

  p_sync : process (clk)
  begin
    if rising_edge(clk) then
      rxd_sync <= rxd_sync(1 downto 0) & rxd;
    end if;
  end process p_sync;

  p_fsm : process (clk)
  begin
    if rising_edge(clk) then
      valid <= '0';
      if rst = '1' then
        state     <= IDLE;
        frame_err <= '0';
      elsif tick = '1' then
        case state is
          when IDLE =>
            if rxd_sync(2) = '0' then
              os_cnt <= (others => '0');
              state  <= START_BIT;
            end if;
          when START_BIT =>
            os_cnt <= os_cnt + 1;
            if os_cnt = G_OVERSAMPLE/2 - 1 then
              os_cnt  <= (others => '0');
              bit_cnt <= (others => '0');
              state   <= DATA_BITS;
            end if;
          when DATA_BITS =>
            os_cnt <= os_cnt + 1;
            if os_cnt = G_OVERSAMPLE - 1 then
              shreg   <= rxd_sync(2) & shreg(7 downto 1);
              bit_cnt <= bit_cnt + 1;
              if bit_cnt = 7 then
                state <= STOP_BIT;
              end if;
            end if;
          when STOP_BIT =>
            os_cnt <= os_cnt + 1;
            if os_cnt = G_OVERSAMPLE - 1 then
              data      <= shreg;
              valid     <= '1';
              frame_err <= not rxd_sync(2);
              state     <= IDLE;
            end if;
        end case;
      end if;
    end if;
  end process p_fsm;

  -- break: line low for more than 10 bit times
  p_break : process (clk)
  begin
    if rising_edge(clk) then
      if rxd_sync(2) = '1' then
        low_cnt <= (others => '0');
        brk     <= '0';
      elsif tick = '1' and low_cnt /= 255 then
        low_cnt <= low_cnt + 1;
      elsif low_cnt = 255 then
        brk <= '1';
      end if;
    end if;
  end process p_break;

end architecture rtl;
