--------------------------------------------------------------------------------
-- stream_path : AXI-Stream FIR filter built from a chain of fir_tap cells
--------------------------------------------------------------------------------
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;
use work.soc_pkg.all;

entity stream_path is
  generic (
    G_DATA_W   : natural := DATA_W;    -- sample width
    G_NUM_TAPS : natural := NUM_TAPS   -- number of FIR taps
  );
  port (
    aclk          : in  std_logic;
    aresetn       : in  std_logic;
    enable        : in  std_logic;     -- from CTRL register
    bypass        : in  std_logic := '0';  -- not in the component declaration of top_soc
    coefs         : in  coef_array_t;
    s_axis_tdata  : in  std_logic_vector(G_DATA_W-1 downto 0);
    s_axis_tvalid : in  std_logic;
    s_axis_tready : out std_logic;
    m_axis_tdata  : out std_logic_vector(G_DATA_W-1 downto 0);
    m_axis_tvalid : out std_logic;
    m_axis_tready : in  std_logic;
    sample_count  : out unsigned(15 downto 0)  -- processed samples
  );
end entity stream_path;

architecture rtl of stream_path is

  constant ACC_W : natural := G_DATA_W + COEF_W + clog2(G_NUM_TAPS);

  type data_chain_t is array (0 to G_NUM_TAPS) of std_logic_vector(G_DATA_W-1 downto 0);
  type acc_chain_t is array (0 to G_NUM_TAPS) of signed(ACC_W-1 downto 0);

  signal tap_data    : data_chain_t;
  signal acc_chain   : acc_chain_t;
  signal valid_chain : std_logic_vector(G_NUM_TAPS downto 0);
  signal ce          : std_logic;
  signal out_reg     : std_logic_vector(G_DATA_W-1 downto 0);
  signal out_valid   : std_logic;
  signal count       : unsigned(15 downto 0);

begin

  ce            <= enable and m_axis_tready;
  s_axis_tready <= ce;

  tap_data(0)    <= s_axis_tdata;
  acc_chain(0)   <= (others => '0');
  valid_chain(0) <= s_axis_tvalid;

  g_taps : for i in 0 to G_NUM_TAPS-1 generate
    u_tap : entity work.fir_tap
      generic map (
        G_DATA_W => G_DATA_W,
        G_COEF_W => COEF_W,
        G_ACC_W  => ACC_W
      )
      port map (
        clk     => aclk,
        rst_n   => aresetn,
        ce      => ce,
        din     => tap_data(i),
        dout    => tap_data(i + 1),
        coef    => coefs(i),
        acc_in  => acc_chain(i),
        acc_out => acc_chain(i + 1),
        vin     => valid_chain(i),
        vout    => valid_chain(i + 1)
      );
  end generate g_taps;

  -- output register: scale the accumulator back to the sample width
  p_out : process (aclk)
  begin
    if rising_edge(aclk) then
      if aresetn = '0' then
        out_reg   <= (others => '0');
        out_valid <= '0';
        count     <= (others => '0');
      elsif ce = '1' then
        out_reg   <= std_logic_vector(acc_chain(G_NUM_TAPS)(ACC_W-1 downto ACC_W-G_DATA_W));
        out_valid <= valid_chain(G_NUM_TAPS);
        if valid_chain(G_NUM_TAPS) = '1' then
          count <= count + 1;
        end if;
      end if;
    end if;
  end process p_out;

  m_axis_tdata  <= tap_data(G_NUM_TAPS) when bypass = '1' else out_reg;
  m_axis_tvalid <= out_valid;
  sample_count  <= count;

end architecture rtl;
