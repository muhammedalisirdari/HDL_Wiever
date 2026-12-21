-- Configuration declaration kept from the original project.
-- The viewer only uses the component -> entity bindings and warns about the rest.
configuration top_soc_cfg of top_soc is
  for rtl
    for u_stream : stream_path
      use entity work.stream_path(rtl);
    end for;
    for all : uart_core
      use entity work.uart_core(rtl);
    end for;
  end for;
end configuration top_soc_cfg;
