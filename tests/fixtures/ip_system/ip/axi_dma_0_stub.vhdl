-- Synthesis stub in the form written for IP cores (write_vhdl -mode synth_stub)
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity axi_dma_0 is
  Port ( 
    s_axi_lite_aclk : in STD_LOGIC;
    m_axi_mm2s_aclk : in STD_LOGIC;
    axi_resetn : in STD_LOGIC;
    s_axi_lite_awaddr : in STD_LOGIC_VECTOR ( 9 downto 0 );
    s_axi_lite_awprot : in STD_LOGIC_VECTOR ( 2 downto 0 );
    s_axi_lite_awvalid : in STD_LOGIC;
    s_axi_lite_awready : out STD_LOGIC;
    s_axi_lite_wdata : in STD_LOGIC_VECTOR ( 31 downto 0 );
    s_axi_lite_wstrb : in STD_LOGIC_VECTOR ( 3 downto 0 );
    s_axi_lite_wvalid : in STD_LOGIC;
    s_axi_lite_wready : out STD_LOGIC;
    s_axi_lite_bresp : out STD_LOGIC_VECTOR ( 1 downto 0 );
    s_axi_lite_bvalid : out STD_LOGIC;
    s_axi_lite_bready : in STD_LOGIC;
    s_axi_lite_araddr : in STD_LOGIC_VECTOR ( 9 downto 0 );
    s_axi_lite_arprot : in STD_LOGIC_VECTOR ( 2 downto 0 );
    s_axi_lite_arvalid : in STD_LOGIC;
    s_axi_lite_arready : out STD_LOGIC;
    s_axi_lite_rdata : out STD_LOGIC_VECTOR ( 31 downto 0 );
    s_axi_lite_rresp : out STD_LOGIC_VECTOR ( 1 downto 0 );
    s_axi_lite_rvalid : out STD_LOGIC;
    s_axi_lite_rready : in STD_LOGIC;
    m_axi_mm2s_awaddr : out STD_LOGIC_VECTOR ( 31 downto 0 );
    m_axi_mm2s_awprot : out STD_LOGIC_VECTOR ( 2 downto 0 );
    m_axi_mm2s_awvalid : out STD_LOGIC;
    m_axi_mm2s_awready : in STD_LOGIC;
    m_axi_mm2s_wdata : out STD_LOGIC_VECTOR ( 31 downto 0 );
    m_axi_mm2s_wstrb : out STD_LOGIC_VECTOR ( 3 downto 0 );
    m_axi_mm2s_wvalid : out STD_LOGIC;
    m_axi_mm2s_wready : in STD_LOGIC;
    m_axi_mm2s_bresp : in STD_LOGIC_VECTOR ( 1 downto 0 );
    m_axi_mm2s_bvalid : in STD_LOGIC;
    m_axi_mm2s_bready : out STD_LOGIC;
    m_axi_mm2s_araddr : out STD_LOGIC_VECTOR ( 31 downto 0 );
    m_axi_mm2s_arprot : out STD_LOGIC_VECTOR ( 2 downto 0 );
    m_axi_mm2s_arvalid : out STD_LOGIC;
    m_axi_mm2s_arready : in STD_LOGIC;
    m_axi_mm2s_rdata : in STD_LOGIC_VECTOR ( 31 downto 0 );
    m_axi_mm2s_rresp : in STD_LOGIC_VECTOR ( 1 downto 0 );
    m_axi_mm2s_rvalid : in STD_LOGIC;
    m_axi_mm2s_rready : out STD_LOGIC;
    m_axi_mm2s_awid : out STD_LOGIC_VECTOR ( 11 downto 0 );
    m_axi_mm2s_awlen : out STD_LOGIC_VECTOR ( 7 downto 0 );
    m_axi_mm2s_awsize : out STD_LOGIC_VECTOR ( 2 downto 0 );
    m_axi_mm2s_awburst : out STD_LOGIC_VECTOR ( 1 downto 0 );
    m_axi_mm2s_wlast : out STD_LOGIC;
    m_axi_mm2s_bid : in STD_LOGIC_VECTOR ( 11 downto 0 );
    m_axi_mm2s_arid : out STD_LOGIC_VECTOR ( 11 downto 0 );
    m_axi_mm2s_arlen : out STD_LOGIC_VECTOR ( 7 downto 0 );
    m_axi_mm2s_arsize : out STD_LOGIC_VECTOR ( 2 downto 0 );
    m_axi_mm2s_arburst : out STD_LOGIC_VECTOR ( 1 downto 0 );
    m_axi_mm2s_rid : in STD_LOGIC_VECTOR ( 11 downto 0 );
    m_axi_mm2s_rlast : in STD_LOGIC;
    m_axis_mm2s_tdata : out STD_LOGIC_VECTOR ( 31 downto 0 );
    m_axis_mm2s_tkeep : out STD_LOGIC_VECTOR ( 3 downto 0 );
    m_axis_mm2s_tlast : out STD_LOGIC;
    m_axis_mm2s_tvalid : out STD_LOGIC;
    m_axis_mm2s_tready : in STD_LOGIC;
    s_axis_s2mm_tdata : in STD_LOGIC_VECTOR ( 31 downto 0 );
    s_axis_s2mm_tkeep : in STD_LOGIC_VECTOR ( 3 downto 0 );
    s_axis_s2mm_tlast : in STD_LOGIC;
    s_axis_s2mm_tvalid : in STD_LOGIC;
    s_axis_s2mm_tready : out STD_LOGIC;
    mm2s_introut : out STD_LOGIC;
    s2mm_introut : out STD_LOGIC
  );

end axi_dma_0;

architecture stub of axi_dma_0 is
attribute syn_black_box : boolean;
attribute black_box_pad_pin : string;
attribute syn_black_box of stub : architecture is true;
attribute black_box_pad_pin of stub : architecture is "s_axi_lite_aclk,m_axi_mm2s_aclk,axi_resetn,s_axi_lite_awaddr,s_axi_lite_awprot,s_axi_lite_awvalid,s_axi_lite_awready,s_axi_lite_wdata,s_axi_lite_wstrb,s_axi_lite_wvalid,s_axi_lite_wready,s_axi_lite_bresp,s_axi_lite_bvalid,s_axi_lite_bready,s_axi_lite_araddr,s_axi_lite_arprot,s_axi_lite_arvalid,s_axi_lite_arready,s_axi_lite_rdata,s_axi_lite_rresp,s_axi_lite_rvalid,s_axi_lite_rready,m_axi_mm2s_awaddr,m_axi_mm2s_awprot,m_axi_mm2s_awvalid,m_axi_mm2s_awready,m_axi_mm2s_wdata,m_axi_mm2s_wstrb,m_axi_mm2s_wvalid,m_axi_mm2s_wready,m_axi_mm2s_bresp,m_axi_mm2s_bvalid,m_axi_mm2s_bready,m_axi_mm2s_araddr,m_axi_mm2s_arprot,m_axi_mm2s_arvalid,m_axi_mm2s_arready,m_axi_mm2s_rdata,m_axi_mm2s_rresp,m_axi_mm2s_rvalid,m_axi_mm2s_rready,m_axi_mm2s_awid,m_axi_mm2s_awlen,m_axi_mm2s_awsize,m_axi_mm2s_awburst,m_axi_mm2s_wlast,m_axi_mm2s_bid,m_axi_mm2s_arid,m_axi_mm2s_arlen,m_axi_mm2s_arsize,m_axi_mm2s_arburst,m_axi_mm2s_rid,m_axi_mm2s_rlast,m_axis_mm2s_tdata,m_axis_mm2s_tkeep,m_axis_mm2s_tlast,m_axis_mm2s_tvalid,m_axis_mm2s_tready,s_axis_s2mm_tdata,s_axis_s2mm_tkeep,s_axis_s2mm_tlast,s_axis_s2mm_tvalid,s_axis_s2mm_tready,mm2s_introut,s2mm_introut";
attribute X_CORE_INFO : string;
attribute X_CORE_INFO of stub : architecture is "axi_dma_0";
begin
end;
