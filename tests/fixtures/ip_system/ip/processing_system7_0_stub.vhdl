-- Synthesis stub in the form written for IP cores (write_vhdl -mode synth_stub)
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity processing_system7_0 is
  Port ( 
    FCLK_CLK0 : out STD_LOGIC;
    FCLK_RESET0_N : out STD_LOGIC;
    M_AXI_GP0_ACLK : in STD_LOGIC;
    M_AXI_GP0_AWADDR : out STD_LOGIC_VECTOR ( 31 downto 0 );
    M_AXI_GP0_AWPROT : out STD_LOGIC_VECTOR ( 2 downto 0 );
    M_AXI_GP0_AWVALID : out STD_LOGIC;
    M_AXI_GP0_AWREADY : in STD_LOGIC;
    M_AXI_GP0_WDATA : out STD_LOGIC_VECTOR ( 31 downto 0 );
    M_AXI_GP0_WSTRB : out STD_LOGIC_VECTOR ( 3 downto 0 );
    M_AXI_GP0_WVALID : out STD_LOGIC;
    M_AXI_GP0_WREADY : in STD_LOGIC;
    M_AXI_GP0_BRESP : in STD_LOGIC_VECTOR ( 1 downto 0 );
    M_AXI_GP0_BVALID : in STD_LOGIC;
    M_AXI_GP0_BREADY : out STD_LOGIC;
    M_AXI_GP0_ARADDR : out STD_LOGIC_VECTOR ( 31 downto 0 );
    M_AXI_GP0_ARPROT : out STD_LOGIC_VECTOR ( 2 downto 0 );
    M_AXI_GP0_ARVALID : out STD_LOGIC;
    M_AXI_GP0_ARREADY : in STD_LOGIC;
    M_AXI_GP0_RDATA : in STD_LOGIC_VECTOR ( 31 downto 0 );
    M_AXI_GP0_RRESP : in STD_LOGIC_VECTOR ( 1 downto 0 );
    M_AXI_GP0_RVALID : in STD_LOGIC;
    M_AXI_GP0_RREADY : out STD_LOGIC;
    M_AXI_GP0_AWID : out STD_LOGIC_VECTOR ( 11 downto 0 );
    M_AXI_GP0_AWLEN : out STD_LOGIC_VECTOR ( 7 downto 0 );
    M_AXI_GP0_AWSIZE : out STD_LOGIC_VECTOR ( 2 downto 0 );
    M_AXI_GP0_AWBURST : out STD_LOGIC_VECTOR ( 1 downto 0 );
    M_AXI_GP0_WLAST : out STD_LOGIC;
    M_AXI_GP0_BID : in STD_LOGIC_VECTOR ( 11 downto 0 );
    M_AXI_GP0_ARID : out STD_LOGIC_VECTOR ( 11 downto 0 );
    M_AXI_GP0_ARLEN : out STD_LOGIC_VECTOR ( 7 downto 0 );
    M_AXI_GP0_ARSIZE : out STD_LOGIC_VECTOR ( 2 downto 0 );
    M_AXI_GP0_ARBURST : out STD_LOGIC_VECTOR ( 1 downto 0 );
    M_AXI_GP0_RID : in STD_LOGIC_VECTOR ( 11 downto 0 );
    M_AXI_GP0_RLAST : in STD_LOGIC;
    IRQ_F2P : in STD_LOGIC_VECTOR ( 1 downto 0 );
    MIO : inout STD_LOGIC_VECTOR ( 53 downto 0 );
    DDR_CAS_n : inout STD_LOGIC;
    DDR_CKE : inout STD_LOGIC;
    DDR_Clk_n : inout STD_LOGIC;
    DDR_Clk : inout STD_LOGIC;
    DDR_Addr : inout STD_LOGIC_VECTOR ( 14 downto 0 );
    DDR_DQ : inout STD_LOGIC_VECTOR ( 31 downto 0 );
    DDR_DQS : inout STD_LOGIC_VECTOR ( 3 downto 0 );
    PS_SRSTB : inout STD_LOGIC;
    PS_CLK : inout STD_LOGIC;
    PS_PORB : inout STD_LOGIC
  );

end processing_system7_0;

architecture stub of processing_system7_0 is
attribute syn_black_box : boolean;
attribute black_box_pad_pin : string;
attribute syn_black_box of stub : architecture is true;
attribute black_box_pad_pin of stub : architecture is "FCLK_CLK0,FCLK_RESET0_N,M_AXI_GP0_ACLK,M_AXI_GP0_AWADDR,M_AXI_GP0_AWPROT,M_AXI_GP0_AWVALID,M_AXI_GP0_AWREADY,M_AXI_GP0_WDATA,M_AXI_GP0_WSTRB,M_AXI_GP0_WVALID,M_AXI_GP0_WREADY,M_AXI_GP0_BRESP,M_AXI_GP0_BVALID,M_AXI_GP0_BREADY,M_AXI_GP0_ARADDR,M_AXI_GP0_ARPROT,M_AXI_GP0_ARVALID,M_AXI_GP0_ARREADY,M_AXI_GP0_RDATA,M_AXI_GP0_RRESP,M_AXI_GP0_RVALID,M_AXI_GP0_RREADY,M_AXI_GP0_AWID,M_AXI_GP0_AWLEN,M_AXI_GP0_AWSIZE,M_AXI_GP0_AWBURST,M_AXI_GP0_WLAST,M_AXI_GP0_BID,M_AXI_GP0_ARID,M_AXI_GP0_ARLEN,M_AXI_GP0_ARSIZE,M_AXI_GP0_ARBURST,M_AXI_GP0_RID,M_AXI_GP0_RLAST,IRQ_F2P,MIO,DDR_CAS_n,DDR_CKE,DDR_Clk_n,DDR_Clk,DDR_Addr,DDR_DQ,DDR_DQS,PS_SRSTB,PS_CLK,PS_PORB";
attribute X_CORE_INFO : string;
attribute X_CORE_INFO of stub : architecture is "processing_system7_0";
begin
end;
