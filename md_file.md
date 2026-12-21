# Proje: VHDL Yapısal Görüntüleyici (VHDL → Etkileşimli Blok Diyagram)

## Bağlam
Sayısal tasarım mühendisiyim, normalde Siemens (Mentor) HDL Designer kullanıyorum. Eski projelerin bir kısmında HDL Designer kullanılmamış, top seviye dosyalarda component instantiation'lar elle yazılmış. Bu tasarımları metin üzerinden takip etmek çok zor. İstediğim uygulama şu: bir veya birden çok .vhd dosyası ya da bir proje klasörü yüklediğimde tasarımın hiyerarşik, etkileşimli blok diyagramını otomatik oluştursun. Uygulama yalnızca görüntüleyicidir, VHDL dosyalarını asla değiştirmez.

## Teknik çerçeve (öneri; daha iyi bir gerekçen varsa başlamadan önce sor)
- Tamamen offline çalışmalı (kapalı ağ): CDN yok, ağ çağrısı yok, telemetri yok. Tüm bağımlılıklar pakete dahil olmalı.
- Vite + React + TypeScript. Build çıktısı statik dosyalar olsun. Ayrıca tarayıcıda çift tıklayarak açılabilen tek dosyalık bir HTML çıktısı da olsun (ör. vite-plugin-singlefile).
- Yerleşim için elkjs kullan (ELK layered; port tarafı ve sırası kısıtları FIXED_SIDE/FIXED_ORDER ile, compound node'lar ile gruplama). Layout bir Web Worker'da hesaplansın.
- Çizim SVG ile yapılsın: zoom/pan, fit-to-screen, mini harita. Yüzlerce instance ve binlerce net'te akıcı çalışmalı.
- VHDL ayrıştırma: tam bir derleyici gerekmiyor. Yapısal kısımlar için hataya dayanıklı (error-tolerant) bir parser yaz. Anlamadığı yapıyı atlayıp devam etsin ve uyarı listesine dosya:satır bilgisiyle yazsın. tree-sitter-vhdl (WASM) gibi hazır bir çözüm daha sağlamsa değerlendir, kararını gerekçesiyle bildir.
- Katmanlar birbirinden ayrı olsun: Parser → dil bağımsız ara model (Design / Entity / Generic / Port / Instance / Net / Connection) → Layout → Render. İleride Verilog/SystemVerilog parser'ı eklenebilmeli.

## Ayrıştırılacak VHDL yapıları
- library/use; entity'ler: generic'ler ve portlar (isim, yön in/out/inout/buffer, tip, varsayılan değer, satır sonu yorumu)
- architecture: signal/constant/alias bildirimleri, component bildirimleri
- Component instantiation (`u1 : comp generic map(...) port map(...)`) ve direct entity instantiation (`u1 : entity work.foo(rtl)`); configuration görürsen en azından uyarı ver
- İsimli (named) ve sıralı (positional) association
- Port map ifadeleri: `open`, sabitler (`'0'`, `x"00"`, `(others => '0')`), slice (`data(7 downto 0)`), index, record alanı (`rec.field`), dönüşüm fonksiyonları (`std_logic_vector(cnt)` vb.). Bağlantı için ifadedeki temel sinyal adı çıkarılsın, ifadenin tamamı etiket olarak gösterilsin.
- for-generate / if-generate / (2008) case-generate: generate bloğu bir çerçeve olarak çizilsin, for-generate'te "×N" rozeti olsun
- Concurrent assignment'lar ve process'ler küçük gri "glue logic" blokları olarak gösterilsin (okuduğu ve yazdığı sinyallerle). Görünürlükleri açılıp kapatılabilsin.
- VHDL büyük/küçük harf duyarsızdır; `--` ve `/* */` yorumlarını destekle
- Package'lardaki tip ve sabitleri bus genişliğini hesaplamak için mümkünse çöz. Çözülemezse ifadeyi olduğu gibi göster (ör. `[DATA_W-1:0]`).

## Hiyerarşi ve dosya yönetimi
- Tek dosya, çoklu dosya ve klasör yükleme (sürükle-bırak, dosya seçici, klasör seçici). Alt klasörler de taransın.
- Tüm entity'ler indekslensin. Instance'ın entity'si yüklenen dosyalarda varsa içine girilebilsin. Yoksa (Xilinx/Intel IP, unisim primitifleri, eksik dosya) component bildirimindeki portlarla "kara kutu" olarak çizilsin ve farklı bir stille işaretlensin.
- Top entity otomatik tespit edilsin (hiçbir yerde instantiate edilmeyen entity). Birden çok aday varsa kullanıcı seçsin.
- Sol panelde hiyerarşi ağacı olsun (`instance_adı : entity_adı`), üstte breadcrumb (`top > u_dsp > u_fir`). Bloğa çift tıklayınca içine girilsin, breadcrumb veya geri tuşuyla çıkılsın.
- Instance'ta verilen generic değerleri alt seviyeye taşınsın: alt seviye görünümünde o instance'ın generic değerleri gösterilsin.

## Diyagram görünümü
- Her blokta instance adı ve entity adı yazsın. Generic'ler bloğun hemen üst kısmında `GEN => değer` şeklinde görünsün; instance'ta verilmemişse varsayılan değer soluk renkte gösterilsin. Uzun generic listeleri daraltılabilsin.
- Portlar: in solda, out sağda, inout ayırt edilebilir bir sembolle. Port adı bloğun içinde, bağlı net adı hattın üzerinde etiket olarak yazsın.
- Bus'lar kalın çizgi ve genişlik etiketiyle (`[31:0]`), tek bitler ince çizgiyle çizilsin.
- Görüntülenen seviyenin kendi entity portları HDL Designer'daki gibi port sembolleriyle diyagram kenarlarında yer alsın: girişler sol kenarda, çıkışlar sağ kenarda.
- `open` bırakılmış portlar ve sabite bağlı portlar küçük bir işaret ve değer etiketiyle ayırt edilsin.

## Otomatik yerleşim kuralları
1. Sinyal akışı soldan sağa olsun.
2. Clock/reset tespiti: isim örüntüleri (clk, clock, *_clk, rst, reset, *_rst_n, aresetn vb.; ayarlanabilir regex listesi) ve `rising_edge`/`falling_edge` kullanımı. Clock/reset portları sol üstte toplansın. Clock üreten bloklar (MMCM/PLL/clk_wiz, clock/reset generator) sol üste yerleşsin. Clock/reset netleri için hat çizmek yerine yalnızca net etiketi gösteren bir mod olsun (diyagram kalabalıklaşmasın).
3. Arayüz gruplama: portlar isim öneklerine göre gruplansın (s_axi_, m_axi_, s_axis_, m_axis_, spi_, uart_, ddr_, eth_ vb.; ayarlanabilir). Aynı arayüze bağlı bloklar aynı bölgede, arka plan alanı veya ayırıcıyla gösterilsin. AXI / AXI-Stream gibi tanınan arayüzler tek bir "bundle" hat olarak daraltılıp açılabilsin.
4. Blok içi port sırası: önce clock/reset, sonra arayüz grupları, sonra kaynak koddaki sıra.
5. Bloklar elle sürüklenebilsin; "Otomatik yerleşime dön" butonu olsun.

## Etkileşim
- Bir net'e (hat veya etiket) tıklanınca net'in tüm parçaları ve bağlı tüm portlar aynı renkte birkaç kez yanıp sönsün, sonra vurgulu kalsın; geri kalan her şey soluklaşsın. Esc vurguyu temizlesin. Ctrl+tık ile birden çok net farklı renklerle aynı anda vurgulanabilsin.
- Seçili net için sağ panelde net adı, tip/genişlik, sürücüler (driver) ve yükler (load) listelensin. Listeden bir öğeye tıklanınca diyagramda ona odaklanılsın.
- Bir net alt bloğa giriyorsa "alt seviyede takip et" seçeneği olsun: blok açılsın ve aynı net'in alt seviyedeki karşılığı vurgulansın.
- Port veya bloğun üzerine gelince tooltip: tip, yön, varsayılan değer, koddaki yorum, dosya:satır.
- Arama (Ctrl+F): instance, entity, net ve port aranabilsin, sonuca zoom yapılsın.
- Sağ tık → "Kaynak kodu göster": yan panelde syntax highlighting'li VHDL kodu açılsın, ilgili satır vurgulu olsun.

## Renkler ve kalıcılık
- Blok rengi seçilebilsin (hazır palet ve serbest renk). Renk entity bazında (tüm instance'lara) veya instance bazında verilebilsin.
- Opsiyonel "clock domain görünümü": her clock'a bir renk verilsin, o clock'u kullanan bloklar ve netler bu renge boyansın.
- Yerleşim, renkler ve görünüm ayarları proje bazında bir yan dosyaya kaydedilip yüklenebilsin (ör. `proje.vhdviz.json`), ayrıca localStorage'da da tutulsun. VHDL dosyalarına asla yazılmasın.

## Problems paneli (analiz/uyarılar)
- Bağlanmamış (open) giriş portları, hiç sürülmeyen sinyaller, birden çok sürücüsü olan sinyaller, kullanılmayan sinyaller
- Component bildirimi ile entity port listesi arasındaki uyuşmazlıklar (isim, yön, tip)
- Bulunamayan entity'ler, ayrıştırılamayan bölümler (dosya:satır)
- Opsiyonel: farklı clock domain'leri arasında geçen netler için CDC ipucu

## Dışa aktarma
- Mevcut görünüm SVG ve PNG olarak dışa aktarılabilsin (opsiyonel PDF).
- Hiyerarşi, instance listesi ve net listesi CSV olarak dışa aktarılabilsin.

## Kalite ve test
- Parser için Vitest birim testleri yaz.
- `examples/` klasörüne gerçekçi, 3 seviyeli bir test projesi oluştur: clock/reset generator, AXI-Lite register bloğu, AXI-Stream veri yolu, UART. Örnekler şunları içersin: positional association, direct entity instantiation, for-generate, slice'lı port map, `open`, sabite bağlı port, eksik entity (kara kutu), package'da tanımlı bus genişliği, glue logic process'leri.
- Performans hedefi: ~50 dosya, tek seviyede ~200 instance ve ~2000 net ile akıcı kullanım.
- Kod ve tanımlayıcılar İngilizce olsun. Arayüz dili İngilizce olsun, ama tüm arayüz metinleri tek bir dosyada toplansın ki ileride Türkçe eklenebilsin.

## Çalışma şekli
- Başlamadan önce mimariyi, ara veri modelini ve aşama planını kısaca sun, belirsiz noktaları sor.
- Aşamalar:
  1. Parser + ara model + testler (UI yok; CLI ile bir VHDL klasöründen JSON çıktısı alabileyim)
  2. Tek seviye diyagram: bloklar, portlar, netler, ELK yerleşimi, net vurgulama
  3. Hiyerarşi gezinme, generic gösterimi, çoklu dosya/klasör yükleme, kara kutular
  4. Yerleşim kuralları (clock/reset, arayüz gruplama), renk seçimi, kalıcılık
  5. Problems paneli, arama, kaynak kod görünümü, dışa aktarma
- Her aşamanın sonunda uygulama çalışır durumda olsun. `examples/` ile kendin dene, sonra ne yaptığını ve bilinen eksikleri kısaca özetle.
