# Example project

A small, realistic 3-level design used for tests and manual checks of the viewer.

```
top_soc                      (top/top_soc.vhd)
├── u_clk_rst : clk_rst_gen  component, positional association
│   └── u_mmcm : clk_wiz_0   Vivado IP, component only -> black box
├── u_regs : axil_regs       direct entity instantiation, AXI-Lite slave
├── u_stream : stream_path   AXI-Stream FIR
│   └── g_taps (for-generate, x NUM_TAPS)
│       └── u_tap : fir_tap
├── u_uart : uart_core
│   ├── u_tx : uart_tx       component, slice in port map
│   └── u_rx : uart_rx       direct entity, positional association
└── u_ila : ila_0            missing IP -> black box, open / constant ports
```

Covered constructs: package constants used for bus widths (`soc_pkg`: `DATA_W`,
`AXI_DATA_W`, `NUM_TAPS`, deferred constant, `clog2` function body),
positional / named association, direct entity instantiation, for-generate,
if-generate (with `not G_SIM`), slices / index / record field / conversion
function actuals, `open`, constants (`'0'`, `(others => '0')`), glue logic
(processes and concurrent assignments), a configuration declaration
(`top/top_soc_cfg.vhd`, produces a warning), an intentional component/entity
mismatch (`stream_path.bypass`) and an unused signal (`spare_dbg`).
