library ieee;
use ieee.std_logic_1164.all;

entity system_top is
  port (
    sys_clk : in STD_LOGIC;
    sys_rst : in STD_LOGIC;
    uart_rx : in STD_LOGIC;
    uart_tx : out STD_LOGIC;
    gpio_in : in STD_LOGIC_VECTOR ( 7 downto 0 );
    leds : out STD_LOGIC_VECTOR ( 7 downto 0 );
    DDR_DQ : inout STD_LOGIC_VECTOR ( 31 downto 0 );
    DDR_Addr : inout STD_LOGIC_VECTOR ( 14 downto 0 );
    DDR_DQS : inout STD_LOGIC_VECTOR ( 3 downto 0 );
    FIXED_IO_mio : inout STD_LOGIC_VECTOR ( 53 downto 0 );
    FIXED_IO_ps_clk : inout STD_LOGIC;
    FIXED_IO_ps_porb : inout STD_LOGIC;
    FIXED_IO_ps_srstb : inout STD_LOGIC
  );
end entity system_top;

architecture rtl of system_top is
  component clk_wiz_0
    port (
      clk_out1 : out STD_LOGIC;
      clk_out2 : out STD_LOGIC;
      reset : in STD_LOGIC;
      locked : out STD_LOGIC;
      clk_in1 : in STD_LOGIC
    );
  end component;
  component proc_sys_reset_0
    port (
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
  end component;
  component processing_system7_0
    port (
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
  end component;
  component axi_interconnect_0
    port (
      ACLK : in STD_LOGIC;
      ARESETN : in STD_LOGIC;
      S00_AXI_AWADDR : in STD_LOGIC_VECTOR ( 31 downto 0 );
      S00_AXI_AWPROT : in STD_LOGIC_VECTOR ( 2 downto 0 );
      S00_AXI_AWVALID : in STD_LOGIC;
      S00_AXI_AWREADY : out STD_LOGIC;
      S00_AXI_WDATA : in STD_LOGIC_VECTOR ( 31 downto 0 );
      S00_AXI_WSTRB : in STD_LOGIC_VECTOR ( 3 downto 0 );
      S00_AXI_WVALID : in STD_LOGIC;
      S00_AXI_WREADY : out STD_LOGIC;
      S00_AXI_BRESP : out STD_LOGIC_VECTOR ( 1 downto 0 );
      S00_AXI_BVALID : out STD_LOGIC;
      S00_AXI_BREADY : in STD_LOGIC;
      S00_AXI_ARADDR : in STD_LOGIC_VECTOR ( 31 downto 0 );
      S00_AXI_ARPROT : in STD_LOGIC_VECTOR ( 2 downto 0 );
      S00_AXI_ARVALID : in STD_LOGIC;
      S00_AXI_ARREADY : out STD_LOGIC;
      S00_AXI_RDATA : out STD_LOGIC_VECTOR ( 31 downto 0 );
      S00_AXI_RRESP : out STD_LOGIC_VECTOR ( 1 downto 0 );
      S00_AXI_RVALID : out STD_LOGIC;
      S00_AXI_RREADY : in STD_LOGIC;
      S00_AXI_AWID : in STD_LOGIC_VECTOR ( 11 downto 0 );
      S00_AXI_AWLEN : in STD_LOGIC_VECTOR ( 7 downto 0 );
      S00_AXI_AWSIZE : in STD_LOGIC_VECTOR ( 2 downto 0 );
      S00_AXI_AWBURST : in STD_LOGIC_VECTOR ( 1 downto 0 );
      S00_AXI_WLAST : in STD_LOGIC;
      S00_AXI_BID : out STD_LOGIC_VECTOR ( 11 downto 0 );
      S00_AXI_ARID : in STD_LOGIC_VECTOR ( 11 downto 0 );
      S00_AXI_ARLEN : in STD_LOGIC_VECTOR ( 7 downto 0 );
      S00_AXI_ARSIZE : in STD_LOGIC_VECTOR ( 2 downto 0 );
      S00_AXI_ARBURST : in STD_LOGIC_VECTOR ( 1 downto 0 );
      S00_AXI_RID : out STD_LOGIC_VECTOR ( 11 downto 0 );
      S00_AXI_RLAST : out STD_LOGIC;
      M00_ACLK : in STD_LOGIC;
      M00_ARESETN : in STD_LOGIC;
      M00_AXI_AWADDR : out STD_LOGIC_VECTOR ( 31 downto 0 );
      M00_AXI_AWPROT : out STD_LOGIC_VECTOR ( 2 downto 0 );
      M00_AXI_AWVALID : out STD_LOGIC;
      M00_AXI_AWREADY : in STD_LOGIC;
      M00_AXI_WDATA : out STD_LOGIC_VECTOR ( 31 downto 0 );
      M00_AXI_WSTRB : out STD_LOGIC_VECTOR ( 3 downto 0 );
      M00_AXI_WVALID : out STD_LOGIC;
      M00_AXI_WREADY : in STD_LOGIC;
      M00_AXI_BRESP : in STD_LOGIC_VECTOR ( 1 downto 0 );
      M00_AXI_BVALID : in STD_LOGIC;
      M00_AXI_BREADY : out STD_LOGIC;
      M00_AXI_ARADDR : out STD_LOGIC_VECTOR ( 31 downto 0 );
      M00_AXI_ARPROT : out STD_LOGIC_VECTOR ( 2 downto 0 );
      M00_AXI_ARVALID : out STD_LOGIC;
      M00_AXI_ARREADY : in STD_LOGIC;
      M00_AXI_RDATA : in STD_LOGIC_VECTOR ( 31 downto 0 );
      M00_AXI_RRESP : in STD_LOGIC_VECTOR ( 1 downto 0 );
      M00_AXI_RVALID : in STD_LOGIC;
      M00_AXI_RREADY : out STD_LOGIC;
      M01_ACLK : in STD_LOGIC;
      M01_ARESETN : in STD_LOGIC;
      M01_AXI_AWADDR : out STD_LOGIC_VECTOR ( 31 downto 0 );
      M01_AXI_AWPROT : out STD_LOGIC_VECTOR ( 2 downto 0 );
      M01_AXI_AWVALID : out STD_LOGIC;
      M01_AXI_AWREADY : in STD_LOGIC;
      M01_AXI_WDATA : out STD_LOGIC_VECTOR ( 31 downto 0 );
      M01_AXI_WSTRB : out STD_LOGIC_VECTOR ( 3 downto 0 );
      M01_AXI_WVALID : out STD_LOGIC;
      M01_AXI_WREADY : in STD_LOGIC;
      M01_AXI_BRESP : in STD_LOGIC_VECTOR ( 1 downto 0 );
      M01_AXI_BVALID : in STD_LOGIC;
      M01_AXI_BREADY : out STD_LOGIC;
      M01_AXI_ARADDR : out STD_LOGIC_VECTOR ( 31 downto 0 );
      M01_AXI_ARPROT : out STD_LOGIC_VECTOR ( 2 downto 0 );
      M01_AXI_ARVALID : out STD_LOGIC;
      M01_AXI_ARREADY : in STD_LOGIC;
      M01_AXI_RDATA : in STD_LOGIC_VECTOR ( 31 downto 0 );
      M01_AXI_RRESP : in STD_LOGIC_VECTOR ( 1 downto 0 );
      M01_AXI_RVALID : in STD_LOGIC;
      M01_AXI_RREADY : out STD_LOGIC;
      M02_ACLK : in STD_LOGIC;
      M02_ARESETN : in STD_LOGIC;
      M02_AXI_AWADDR : out STD_LOGIC_VECTOR ( 31 downto 0 );
      M02_AXI_AWPROT : out STD_LOGIC_VECTOR ( 2 downto 0 );
      M02_AXI_AWVALID : out STD_LOGIC;
      M02_AXI_AWREADY : in STD_LOGIC;
      M02_AXI_WDATA : out STD_LOGIC_VECTOR ( 31 downto 0 );
      M02_AXI_WSTRB : out STD_LOGIC_VECTOR ( 3 downto 0 );
      M02_AXI_WVALID : out STD_LOGIC;
      M02_AXI_WREADY : in STD_LOGIC;
      M02_AXI_BRESP : in STD_LOGIC_VECTOR ( 1 downto 0 );
      M02_AXI_BVALID : in STD_LOGIC;
      M02_AXI_BREADY : out STD_LOGIC;
      M02_AXI_ARADDR : out STD_LOGIC_VECTOR ( 31 downto 0 );
      M02_AXI_ARPROT : out STD_LOGIC_VECTOR ( 2 downto 0 );
      M02_AXI_ARVALID : out STD_LOGIC;
      M02_AXI_ARREADY : in STD_LOGIC;
      M02_AXI_RDATA : in STD_LOGIC_VECTOR ( 31 downto 0 );
      M02_AXI_RRESP : in STD_LOGIC_VECTOR ( 1 downto 0 );
      M02_AXI_RVALID : in STD_LOGIC;
      M02_AXI_RREADY : out STD_LOGIC
    );
  end component;
  component axi_gpio_0
    port (
      s_axi_aclk : in STD_LOGIC;
      s_axi_aresetn : in STD_LOGIC;
      s_axi_awaddr : in STD_LOGIC_VECTOR ( 8 downto 0 );
      s_axi_awprot : in STD_LOGIC_VECTOR ( 2 downto 0 );
      s_axi_awvalid : in STD_LOGIC;
      s_axi_awready : out STD_LOGIC;
      s_axi_wdata : in STD_LOGIC_VECTOR ( 31 downto 0 );
      s_axi_wstrb : in STD_LOGIC_VECTOR ( 3 downto 0 );
      s_axi_wvalid : in STD_LOGIC;
      s_axi_wready : out STD_LOGIC;
      s_axi_bresp : out STD_LOGIC_VECTOR ( 1 downto 0 );
      s_axi_bvalid : out STD_LOGIC;
      s_axi_bready : in STD_LOGIC;
      s_axi_araddr : in STD_LOGIC_VECTOR ( 8 downto 0 );
      s_axi_arprot : in STD_LOGIC_VECTOR ( 2 downto 0 );
      s_axi_arvalid : in STD_LOGIC;
      s_axi_arready : out STD_LOGIC;
      s_axi_rdata : out STD_LOGIC_VECTOR ( 31 downto 0 );
      s_axi_rresp : out STD_LOGIC_VECTOR ( 1 downto 0 );
      s_axi_rvalid : out STD_LOGIC;
      s_axi_rready : in STD_LOGIC;
      gpio_io_i : in STD_LOGIC_VECTOR ( 7 downto 0 );
      gpio2_io_o : out STD_LOGIC_VECTOR ( 7 downto 0 )
    );
  end component;
  component axi_uartlite_0
    port (
      s_axi_aclk : in STD_LOGIC;
      s_axi_aresetn : in STD_LOGIC;
      interrupt : out STD_LOGIC;
      s_axi_awaddr : in STD_LOGIC_VECTOR ( 3 downto 0 );
      s_axi_awprot : in STD_LOGIC_VECTOR ( 2 downto 0 );
      s_axi_awvalid : in STD_LOGIC;
      s_axi_awready : out STD_LOGIC;
      s_axi_wdata : in STD_LOGIC_VECTOR ( 31 downto 0 );
      s_axi_wstrb : in STD_LOGIC_VECTOR ( 3 downto 0 );
      s_axi_wvalid : in STD_LOGIC;
      s_axi_wready : out STD_LOGIC;
      s_axi_bresp : out STD_LOGIC_VECTOR ( 1 downto 0 );
      s_axi_bvalid : out STD_LOGIC;
      s_axi_bready : in STD_LOGIC;
      s_axi_araddr : in STD_LOGIC_VECTOR ( 3 downto 0 );
      s_axi_arprot : in STD_LOGIC_VECTOR ( 2 downto 0 );
      s_axi_arvalid : in STD_LOGIC;
      s_axi_arready : out STD_LOGIC;
      s_axi_rdata : out STD_LOGIC_VECTOR ( 31 downto 0 );
      s_axi_rresp : out STD_LOGIC_VECTOR ( 1 downto 0 );
      s_axi_rvalid : out STD_LOGIC;
      s_axi_rready : in STD_LOGIC;
      rx : in STD_LOGIC;
      tx : out STD_LOGIC
    );
  end component;
  component axi_dma_0
    port (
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
  end component;
  component fifo_generator_0
    port (
      s_aclk : in STD_LOGIC;
      s_aresetn : in STD_LOGIC;
      s_axis_tdata : in STD_LOGIC_VECTOR ( 31 downto 0 );
      s_axis_tkeep : in STD_LOGIC_VECTOR ( 3 downto 0 );
      s_axis_tlast : in STD_LOGIC;
      s_axis_tvalid : in STD_LOGIC;
      s_axis_tready : out STD_LOGIC;
      m_axis_tdata : out STD_LOGIC_VECTOR ( 31 downto 0 );
      m_axis_tkeep : out STD_LOGIC_VECTOR ( 3 downto 0 );
      m_axis_tlast : out STD_LOGIC;
      m_axis_tvalid : out STD_LOGIC;
      m_axis_tready : in STD_LOGIC
    );
  end component;
  component ila_0
    port (
      clk : in STD_LOGIC;
      probe0 : in STD_LOGIC_VECTOR ( 31 downto 0 );
      probe1 : in STD_LOGIC_VECTOR ( 0 downto 0 );
      probe2 : in STD_LOGIC_VECTOR ( 0 downto 0 )
    );
  end component;
  component blk_mem_gen_0
    port (
      clka : in STD_LOGIC;
      ena : in STD_LOGIC;
      wea : in STD_LOGIC_VECTOR ( 0 downto 0 );
      addra : in STD_LOGIC_VECTOR ( 9 downto 0 );
      dina : in STD_LOGIC_VECTOR ( 31 downto 0 );
      douta : out STD_LOGIC_VECTOR ( 31 downto 0 )
    );
  end component;
  signal bram_dout : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal clk_100 : STD_LOGIC;
  signal clk_200 : STD_LOGIC;
  signal clk_locked : STD_LOGIC;
  signal dma_araddr : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal dma_araddr : STD_LOGIC_VECTOR ( 9 downto 0 );
  signal dma_arprot : STD_LOGIC_VECTOR ( 2 downto 0 );
  signal dma_arready : STD_LOGIC;
  signal dma_arvalid : STD_LOGIC;
  signal dma_awaddr : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal dma_awaddr : STD_LOGIC_VECTOR ( 9 downto 0 );
  signal dma_awprot : STD_LOGIC_VECTOR ( 2 downto 0 );
  signal dma_awready : STD_LOGIC;
  signal dma_awvalid : STD_LOGIC;
  signal dma_bready : STD_LOGIC;
  signal dma_bresp : STD_LOGIC_VECTOR ( 1 downto 0 );
  signal dma_bvalid : STD_LOGIC;
  signal dma_irq : STD_LOGIC;
  signal dma_rdata : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal dma_rready : STD_LOGIC;
  signal dma_rresp : STD_LOGIC_VECTOR ( 1 downto 0 );
  signal dma_rvalid : STD_LOGIC;
  signal dma_wdata : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal dma_wready : STD_LOGIC;
  signal dma_wstrb : STD_LOGIC_VECTOR ( 3 downto 0 );
  signal dma_wvalid : STD_LOGIC;
  signal fclk0 : STD_LOGIC;
  signal gp0_araddr : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal gp0_arburst : STD_LOGIC_VECTOR ( 1 downto 0 );
  signal gp0_arid : STD_LOGIC_VECTOR ( 11 downto 0 );
  signal gp0_arlen : STD_LOGIC_VECTOR ( 7 downto 0 );
  signal gp0_arprot : STD_LOGIC_VECTOR ( 2 downto 0 );
  signal gp0_arready : STD_LOGIC;
  signal gp0_arsize : STD_LOGIC_VECTOR ( 2 downto 0 );
  signal gp0_arvalid : STD_LOGIC;
  signal gp0_awaddr : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal gp0_awburst : STD_LOGIC_VECTOR ( 1 downto 0 );
  signal gp0_awid : STD_LOGIC_VECTOR ( 11 downto 0 );
  signal gp0_awlen : STD_LOGIC_VECTOR ( 7 downto 0 );
  signal gp0_awprot : STD_LOGIC_VECTOR ( 2 downto 0 );
  signal gp0_awready : STD_LOGIC;
  signal gp0_awsize : STD_LOGIC_VECTOR ( 2 downto 0 );
  signal gp0_awvalid : STD_LOGIC;
  signal gp0_bid : STD_LOGIC_VECTOR ( 11 downto 0 );
  signal gp0_bready : STD_LOGIC;
  signal gp0_bresp : STD_LOGIC_VECTOR ( 1 downto 0 );
  signal gp0_bvalid : STD_LOGIC;
  signal gp0_rdata : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal gp0_rid : STD_LOGIC_VECTOR ( 11 downto 0 );
  signal gp0_rlast : STD_LOGIC;
  signal gp0_rready : STD_LOGIC;
  signal gp0_rresp : STD_LOGIC_VECTOR ( 1 downto 0 );
  signal gp0_rvalid : STD_LOGIC;
  signal gp0_wdata : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal gp0_wlast : STD_LOGIC;
  signal gp0_wready : STD_LOGIC;
  signal gp0_wstrb : STD_LOGIC_VECTOR ( 3 downto 0 );
  signal gp0_wvalid : STD_LOGIC;
  signal gpio_araddr : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal gpio_araddr : STD_LOGIC_VECTOR ( 8 downto 0 );
  signal gpio_arprot : STD_LOGIC_VECTOR ( 2 downto 0 );
  signal gpio_arready : STD_LOGIC;
  signal gpio_arvalid : STD_LOGIC;
  signal gpio_awaddr : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal gpio_awaddr : STD_LOGIC_VECTOR ( 8 downto 0 );
  signal gpio_awprot : STD_LOGIC_VECTOR ( 2 downto 0 );
  signal gpio_awready : STD_LOGIC;
  signal gpio_awvalid : STD_LOGIC;
  signal gpio_bready : STD_LOGIC;
  signal gpio_bresp : STD_LOGIC_VECTOR ( 1 downto 0 );
  signal gpio_bvalid : STD_LOGIC;
  signal gpio_rdata : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal gpio_rready : STD_LOGIC;
  signal gpio_rresp : STD_LOGIC_VECTOR ( 1 downto 0 );
  signal gpio_rvalid : STD_LOGIC;
  signal gpio_wdata : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal gpio_wready : STD_LOGIC;
  signal gpio_wstrb : STD_LOGIC_VECTOR ( 3 downto 0 );
  signal gpio_wvalid : STD_LOGIC;
  signal ic_aresetn_v : STD_LOGIC_VECTOR ( 0 downto 0 );
  signal irq_f2p : STD_LOGIC_VECTOR ( 1 downto 0 );
  signal mm2s_tdata : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal mm2s_tkeep : STD_LOGIC_VECTOR ( 3 downto 0 );
  signal mm2s_tlast : STD_LOGIC;
  signal mm2s_tready : STD_LOGIC;
  signal mm2s_tvalid : STD_LOGIC;
  signal periph_aresetn : STD_LOGIC;
  signal periph_aresetn_v : STD_LOGIC_VECTOR ( 0 downto 0 );
  signal ps_reset_n : STD_LOGIC;
  signal s2mm_tdata : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal s2mm_tkeep : STD_LOGIC_VECTOR ( 3 downto 0 );
  signal s2mm_tlast : STD_LOGIC;
  signal s2mm_tready : STD_LOGIC;
  signal s2mm_tvalid : STD_LOGIC;
  signal uart_araddr : STD_LOGIC_VECTOR ( 3 downto 0 );
  signal uart_araddr : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal uart_arprot : STD_LOGIC_VECTOR ( 2 downto 0 );
  signal uart_arready : STD_LOGIC;
  signal uart_arvalid : STD_LOGIC;
  signal uart_awaddr : STD_LOGIC_VECTOR ( 3 downto 0 );
  signal uart_awaddr : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal uart_awprot : STD_LOGIC_VECTOR ( 2 downto 0 );
  signal uart_awready : STD_LOGIC;
  signal uart_awvalid : STD_LOGIC;
  signal uart_bready : STD_LOGIC;
  signal uart_bresp : STD_LOGIC_VECTOR ( 1 downto 0 );
  signal uart_bvalid : STD_LOGIC;
  signal uart_irq : STD_LOGIC;
  signal uart_irq : STD_LOGIC_VECTOR ( 0 downto 0 );
  signal uart_rdata : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal uart_rready : STD_LOGIC;
  signal uart_rresp : STD_LOGIC_VECTOR ( 1 downto 0 );
  signal uart_rvalid : STD_LOGIC;
  signal uart_wdata : STD_LOGIC_VECTOR ( 31 downto 0 );
  signal uart_wready : STD_LOGIC;
  signal uart_wstrb : STD_LOGIC_VECTOR ( 3 downto 0 );
  signal uart_wvalid : STD_LOGIC;
  signal irq_f2p : std_logic_vector(1 downto 0);
begin
  irq_f2p <= dma_irq & uart_irq;
  periph_aresetn <= periph_aresetn_v(0);

  u_clk : clk_wiz_0
    port map (
      clk_out1 => clk_100,
      clk_out2 => clk_200,
      reset => sys_rst,
      locked => clk_locked,
      clk_in1 => sys_clk
    );
  u_rst : proc_sys_reset_0
    port map (
      slowest_sync_clk => clk_100,
      ext_reset_in => ps_reset_n,
      aux_reset_in => '0',
      mb_debug_sys_rst => '0',
      dcm_locked => clk_locked,
      mb_reset => open,
      bus_struct_reset => open,
      peripheral_reset => open,
      interconnect_aresetn => ic_aresetn_v,
      peripheral_aresetn => periph_aresetn_v
    );
  u_ps : processing_system7_0
    port map (
      FCLK_CLK0 => fclk0,
      FCLK_RESET0_N => ps_reset_n,
      M_AXI_GP0_ACLK => clk_100,
      M_AXI_GP0_AWADDR => gp0_awaddr,
      M_AXI_GP0_AWPROT => gp0_awprot,
      M_AXI_GP0_AWVALID => gp0_awvalid,
      M_AXI_GP0_AWREADY => gp0_awready,
      M_AXI_GP0_WDATA => gp0_wdata,
      M_AXI_GP0_WSTRB => gp0_wstrb,
      M_AXI_GP0_WVALID => gp0_wvalid,
      M_AXI_GP0_WREADY => gp0_wready,
      M_AXI_GP0_BRESP => gp0_bresp,
      M_AXI_GP0_BVALID => gp0_bvalid,
      M_AXI_GP0_BREADY => gp0_bready,
      M_AXI_GP0_ARADDR => gp0_araddr,
      M_AXI_GP0_ARPROT => gp0_arprot,
      M_AXI_GP0_ARVALID => gp0_arvalid,
      M_AXI_GP0_ARREADY => gp0_arready,
      M_AXI_GP0_RDATA => gp0_rdata,
      M_AXI_GP0_RRESP => gp0_rresp,
      M_AXI_GP0_RVALID => gp0_rvalid,
      M_AXI_GP0_RREADY => gp0_rready,
      M_AXI_GP0_AWID => gp0_awid,
      M_AXI_GP0_AWLEN => gp0_awlen,
      M_AXI_GP0_AWSIZE => gp0_awsize,
      M_AXI_GP0_AWBURST => gp0_awburst,
      M_AXI_GP0_WLAST => gp0_wlast,
      M_AXI_GP0_BID => gp0_bid,
      M_AXI_GP0_ARID => gp0_arid,
      M_AXI_GP0_ARLEN => gp0_arlen,
      M_AXI_GP0_ARSIZE => gp0_arsize,
      M_AXI_GP0_ARBURST => gp0_arburst,
      M_AXI_GP0_RID => gp0_rid,
      M_AXI_GP0_RLAST => gp0_rlast,
      IRQ_F2P => irq_f2p,
      MIO => FIXED_IO_mio,
      DDR_CAS_n => open,
      DDR_CKE => open,
      DDR_Clk_n => open,
      DDR_Clk => open,
      DDR_Addr => DDR_Addr,
      DDR_DQ => DDR_DQ,
      DDR_DQS => DDR_DQS,
      PS_SRSTB => FIXED_IO_ps_srstb,
      PS_CLK => FIXED_IO_ps_clk,
      PS_PORB => FIXED_IO_ps_porb
    );
  u_ic : axi_interconnect_0
    port map (
      ACLK => clk_100,
      ARESETN => periph_aresetn,
      S00_AXI_AWADDR => gp0_awaddr,
      S00_AXI_AWPROT => gp0_awprot,
      S00_AXI_AWVALID => gp0_awvalid,
      S00_AXI_AWREADY => gp0_awready,
      S00_AXI_WDATA => gp0_wdata,
      S00_AXI_WSTRB => gp0_wstrb,
      S00_AXI_WVALID => gp0_wvalid,
      S00_AXI_WREADY => gp0_wready,
      S00_AXI_BRESP => gp0_bresp,
      S00_AXI_BVALID => gp0_bvalid,
      S00_AXI_BREADY => gp0_bready,
      S00_AXI_ARADDR => gp0_araddr,
      S00_AXI_ARPROT => gp0_arprot,
      S00_AXI_ARVALID => gp0_arvalid,
      S00_AXI_ARREADY => gp0_arready,
      S00_AXI_RDATA => gp0_rdata,
      S00_AXI_RRESP => gp0_rresp,
      S00_AXI_RVALID => gp0_rvalid,
      S00_AXI_RREADY => gp0_rready,
      S00_AXI_AWID => gp0_awid,
      S00_AXI_AWLEN => gp0_awlen,
      S00_AXI_AWSIZE => gp0_awsize,
      S00_AXI_AWBURST => gp0_awburst,
      S00_AXI_WLAST => gp0_wlast,
      S00_AXI_BID => gp0_bid,
      S00_AXI_ARID => gp0_arid,
      S00_AXI_ARLEN => gp0_arlen,
      S00_AXI_ARSIZE => gp0_arsize,
      S00_AXI_ARBURST => gp0_arburst,
      S00_AXI_RID => gp0_rid,
      S00_AXI_RLAST => gp0_rlast,
      M00_ACLK => clk_100,
      M00_ARESETN => periph_aresetn,
      M00_AXI_AWADDR => gpio_awaddr,
      M00_AXI_AWPROT => gpio_awprot,
      M00_AXI_AWVALID => gpio_awvalid,
      M00_AXI_AWREADY => gpio_awready,
      M00_AXI_WDATA => gpio_wdata,
      M00_AXI_WSTRB => gpio_wstrb,
      M00_AXI_WVALID => gpio_wvalid,
      M00_AXI_WREADY => gpio_wready,
      M00_AXI_BRESP => gpio_bresp,
      M00_AXI_BVALID => gpio_bvalid,
      M00_AXI_BREADY => gpio_bready,
      M00_AXI_ARADDR => gpio_araddr,
      M00_AXI_ARPROT => gpio_arprot,
      M00_AXI_ARVALID => gpio_arvalid,
      M00_AXI_ARREADY => gpio_arready,
      M00_AXI_RDATA => gpio_rdata,
      M00_AXI_RRESP => gpio_rresp,
      M00_AXI_RVALID => gpio_rvalid,
      M00_AXI_RREADY => gpio_rready,
      M01_ACLK => clk_100,
      M01_ARESETN => periph_aresetn,
      M01_AXI_AWADDR => uart_awaddr,
      M01_AXI_AWPROT => uart_awprot,
      M01_AXI_AWVALID => uart_awvalid,
      M01_AXI_AWREADY => uart_awready,
      M01_AXI_WDATA => uart_wdata,
      M01_AXI_WSTRB => uart_wstrb,
      M01_AXI_WVALID => uart_wvalid,
      M01_AXI_WREADY => uart_wready,
      M01_AXI_BRESP => uart_bresp,
      M01_AXI_BVALID => uart_bvalid,
      M01_AXI_BREADY => uart_bready,
      M01_AXI_ARADDR => uart_araddr,
      M01_AXI_ARPROT => uart_arprot,
      M01_AXI_ARVALID => uart_arvalid,
      M01_AXI_ARREADY => uart_arready,
      M01_AXI_RDATA => uart_rdata,
      M01_AXI_RRESP => uart_rresp,
      M01_AXI_RVALID => uart_rvalid,
      M01_AXI_RREADY => uart_rready,
      M02_ACLK => clk_100,
      M02_ARESETN => periph_aresetn,
      M02_AXI_AWADDR => dma_awaddr,
      M02_AXI_AWPROT => dma_awprot,
      M02_AXI_AWVALID => dma_awvalid,
      M02_AXI_AWREADY => dma_awready,
      M02_AXI_WDATA => dma_wdata,
      M02_AXI_WSTRB => dma_wstrb,
      M02_AXI_WVALID => dma_wvalid,
      M02_AXI_WREADY => dma_wready,
      M02_AXI_BRESP => dma_bresp,
      M02_AXI_BVALID => dma_bvalid,
      M02_AXI_BREADY => dma_bready,
      M02_AXI_ARADDR => dma_araddr,
      M02_AXI_ARPROT => dma_arprot,
      M02_AXI_ARVALID => dma_arvalid,
      M02_AXI_ARREADY => dma_arready,
      M02_AXI_RDATA => dma_rdata,
      M02_AXI_RRESP => dma_rresp,
      M02_AXI_RVALID => dma_rvalid,
      M02_AXI_RREADY => dma_rready
    );
  u_gpio : axi_gpio_0
    port map (
      s_axi_aclk => clk_100,
      s_axi_aresetn => periph_aresetn,
      s_axi_awaddr => gpio_awaddr,
      s_axi_awprot => gpio_awprot,
      s_axi_awvalid => gpio_awvalid,
      s_axi_awready => gpio_awready,
      s_axi_wdata => gpio_wdata,
      s_axi_wstrb => gpio_wstrb,
      s_axi_wvalid => gpio_wvalid,
      s_axi_wready => gpio_wready,
      s_axi_bresp => gpio_bresp,
      s_axi_bvalid => gpio_bvalid,
      s_axi_bready => gpio_bready,
      s_axi_araddr => gpio_araddr,
      s_axi_arprot => gpio_arprot,
      s_axi_arvalid => gpio_arvalid,
      s_axi_arready => gpio_arready,
      s_axi_rdata => gpio_rdata,
      s_axi_rresp => gpio_rresp,
      s_axi_rvalid => gpio_rvalid,
      s_axi_rready => gpio_rready,
      gpio_io_i => gpio_in,
      gpio2_io_o => leds
    );
  u_uart : axi_uartlite_0
    port map (
      s_axi_aclk => clk_100,
      s_axi_aresetn => periph_aresetn,
      interrupt => uart_irq,
      s_axi_awaddr => uart_awaddr,
      s_axi_awprot => uart_awprot,
      s_axi_awvalid => uart_awvalid,
      s_axi_awready => uart_awready,
      s_axi_wdata => uart_wdata,
      s_axi_wstrb => uart_wstrb,
      s_axi_wvalid => uart_wvalid,
      s_axi_wready => uart_wready,
      s_axi_bresp => uart_bresp,
      s_axi_bvalid => uart_bvalid,
      s_axi_bready => uart_bready,
      s_axi_araddr => uart_araddr,
      s_axi_arprot => uart_arprot,
      s_axi_arvalid => uart_arvalid,
      s_axi_arready => uart_arready,
      s_axi_rdata => uart_rdata,
      s_axi_rresp => uart_rresp,
      s_axi_rvalid => uart_rvalid,
      s_axi_rready => uart_rready,
      rx => uart_rx,
      tx => uart_tx
    );
  u_dma : axi_dma_0
    port map (
      s_axi_lite_aclk => clk_100,
      m_axi_mm2s_aclk => clk_100,
      axi_resetn => periph_aresetn,
      s_axi_lite_awaddr => dma_awaddr,
      s_axi_lite_awprot => dma_awprot,
      s_axi_lite_awvalid => dma_awvalid,
      s_axi_lite_awready => dma_awready,
      s_axi_lite_wdata => dma_wdata,
      s_axi_lite_wstrb => dma_wstrb,
      s_axi_lite_wvalid => dma_wvalid,
      s_axi_lite_wready => dma_wready,
      s_axi_lite_bresp => dma_bresp,
      s_axi_lite_bvalid => dma_bvalid,
      s_axi_lite_bready => dma_bready,
      s_axi_lite_araddr => dma_araddr,
      s_axi_lite_arprot => dma_arprot,
      s_axi_lite_arvalid => dma_arvalid,
      s_axi_lite_arready => dma_arready,
      s_axi_lite_rdata => dma_rdata,
      s_axi_lite_rresp => dma_rresp,
      s_axi_lite_rvalid => dma_rvalid,
      s_axi_lite_rready => dma_rready,
      m_axi_mm2s_awaddr => open,
      m_axi_mm2s_awprot => open,
      m_axi_mm2s_awvalid => open,
      m_axi_mm2s_awready => '0',
      m_axi_mm2s_wdata => open,
      m_axi_mm2s_wstrb => open,
      m_axi_mm2s_wvalid => open,
      m_axi_mm2s_wready => '0',
      m_axi_mm2s_bresp => (others => '0'),
      m_axi_mm2s_bvalid => '0',
      m_axi_mm2s_bready => open,
      m_axi_mm2s_araddr => open,
      m_axi_mm2s_arprot => open,
      m_axi_mm2s_arvalid => open,
      m_axi_mm2s_arready => '0',
      m_axi_mm2s_rdata => (others => '0'),
      m_axi_mm2s_rresp => (others => '0'),
      m_axi_mm2s_rvalid => '0',
      m_axi_mm2s_rready => open,
      m_axi_mm2s_awid => open,
      m_axi_mm2s_awlen => open,
      m_axi_mm2s_awsize => open,
      m_axi_mm2s_awburst => open,
      m_axi_mm2s_wlast => open,
      m_axi_mm2s_bid => (others => '0'),
      m_axi_mm2s_arid => open,
      m_axi_mm2s_arlen => open,
      m_axi_mm2s_arsize => open,
      m_axi_mm2s_arburst => open,
      m_axi_mm2s_rid => (others => '0'),
      m_axi_mm2s_rlast => '0',
      m_axis_mm2s_tdata => mm2s_tdata,
      m_axis_mm2s_tkeep => mm2s_tkeep,
      m_axis_mm2s_tlast => mm2s_tlast,
      m_axis_mm2s_tvalid => mm2s_tvalid,
      m_axis_mm2s_tready => mm2s_tready,
      s_axis_s2mm_tdata => s2mm_tdata,
      s_axis_s2mm_tkeep => s2mm_tkeep,
      s_axis_s2mm_tlast => s2mm_tlast,
      s_axis_s2mm_tvalid => s2mm_tvalid,
      s_axis_s2mm_tready => s2mm_tready,
      mm2s_introut => dma_irq,
      s2mm_introut => open
    );
  u_fifo : fifo_generator_0
    port map (
      s_aclk => clk_100,
      s_aresetn => periph_aresetn,
      s_axis_tdata => mm2s_tdata,
      s_axis_tkeep => mm2s_tkeep,
      s_axis_tlast => mm2s_tlast,
      s_axis_tvalid => mm2s_tvalid,
      s_axis_tready => mm2s_tready,
      m_axis_tdata => s2mm_tdata,
      m_axis_tkeep => s2mm_tkeep,
      m_axis_tlast => s2mm_tlast,
      m_axis_tvalid => s2mm_tvalid,
      m_axis_tready => s2mm_tready
    );
  u_ila : ila_0
    port map (
      clk => clk_100,
      probe0 => gpio_wdata,
      probe1 => uart_irq,
      probe2 => (others => '0')
    );
  u_bram : blk_mem_gen_0
    port map (
      clka => clk_100,
      ena => '0',
      wea => (others => '0'),
      addra => (others => '0'),
      dina => (others => '0'),
      douta => bram_dout
    );
end architecture rtl;
