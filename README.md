# Brick'kitchen — 3B Brick Tasarım ve Baskı Atölyesi

Fotoğraftan, şeffaf PNG görsellerden veya Türkçe/İngilizce metin tariflerinden 3B yazıcıda basılabilir, ekonomik filamentli 3B brick figür ve 2B mozaik tasarımları üreten; katmanlı montaj kılavuzu, canlı voksel editörü ve tümleşik STL + 3B yazıcı tabla önizleyicisi içeren uygulama.

## Özellikler

- **Stüdyo (AI + Çevrimdışı Yerel 2B/3B Motor):**
  - Gemini multimodal 3B tarif üretimi (otomatik model yedekleme zinciri: `gemini-3.6-flash` → `gemini-4-hydrogen` → `gemini-3.5-flash-lite`).
  - AI olmadan anında çalışan gelişmiş **Yerel 3B** ve **2B Mozaik** görsel dönüştürücü (Oklab algısal renk eşleme, yüksek kontrastlı göz/detay koruma, ince aksesuar derinliği ve 4 tasarım stili).
  - 14 hazır 3B örnek model, 3B ↔ 2B anlık geçiş, ekonomik iç boşaltma kabuğu ve desteksiz 45° yandan geçmeli kırlangıç kilitleri.
- **Montaj Kılavuzu:** Adım adım tuğla/katman animasyonu, 2B üstten yerleşim planı, parça kutusu ve yazdırılabilir HTML/PDF kitapçık dışa aktarımı.
- **Katman Editörü:** 40 renkli PLA filament paleti, fırça/silgi/doldur/damlalık araçları, X ekseni simetri, geri/ileri alma (Ctrl+Z / Ctrl+Y).
- **Baskı & STL (Tümleşik Yazıcı Önizleme):**
  - **Mod A (Parçalı 3B Brick):** Renk bazlı baskı tablaları, 5–10 mm ölçek, Ekonomik/Standart profil, geçme toleransı, tabla parça aralığı, toplu ZIP paketi (STL + CSV BOM + Montaj Kitapçığı).
  - **Mod B (Monolitik STL):** Tek parça kabuk STL, sarkma (overhang) analizi ve kırılabilir konik otomatik destek direkleri.
  - **Mod C (2B Mozaik):** Tek katmanlı renk ayrımlı ve 45° yandan geçmeli kilitli 2B mozaik tablaları.
  - Aynı ekranda canlı 3B yazıcı tablası önizlemesi, X/Y/Z doluluk analizi, PLA maliyet hesabı ve harici `.STL` analizi.

## Kurulum ve Çalıştırma

### Gereksinimler
- Node.js 22.14+ (yerel TypeScript çalıştırma için önerilen: Node 22.14+ / 24+ / 26+)
- `pnpm` 10+

### 1. Bağımlılıkları yükleyin

```bash
pnpm install
```

### 2. Ortam değişkenlerini ayarlayın

```bash
cp .env.example .env
```

`.env` dosyasında `GEMINI_API_KEY` değerini tanımlayın (isteğe bağlıdır; tanımlı değilse tüm yerel 2B/3B motorlar, editör, montaj kılavuzu ve STL araçları çevrimdışı çalışmaya devam eder).

### 3. Geliştirme modu

```bash
pnpm dev
```

Uygulama varsayılan olarak `http://localhost:3000` adresinde açılır.

### 4. Üretim derlemesi ve başlatma (Web)

```bash
pnpm check   # TypeScript tip kontrolü + birim testleri + web ve Electron derlemesi
pnpm start   # NODE_ENV=production node server.ts
```

### 5. Taşınabilir Masaüstü Uygulaması (Electron — Linux & Windows)

Uygulama Node.js veya kurulum gerektirmeden doğrudan çalışabilen tek dosyalı taşınabilir masaüstü paketleri olarak derlenebilir:

```bash
pnpm electron:start   # Yerel Electron masaüstü penceresini hemen başlatır
pnpm pack:linux       # Linux AppImage + FUSE gerektirmeyen taşınabilir .tar.gz üretir
pnpm pack:win         # release/Brick-kitchen-1.0.0-windows-portable-x64.exe üretir
pnpm pack:all         # Hem Linux (AppImage + tar.gz) hem Windows taşınabilir .exe üretir
```

- **Linux FUSE Notu (Ubuntu 24.04/26.04):** Sisteminizde `libfuse2` kurulu değilse AppImage dosyasını `APPIMAGE_EXTRACT_AND_RUN=1 ./release/Brick-kitchen-1.0.0-linux-x86_64.AppImage` komutuyla çalıştırabilir veya hiç FUSE gerektirmeyen `release/Brick-kitchen-1.0.0-linux-x64.tar.gz` arşivini açıp `./brick-kitchen` dosyasını doğrudan başlatabilirsiniz.
- **Çevrimdışı Kullanım:** Yerel 3B/2B motorlar, tüm hazır modeller, katman editörü, montaj kılavuzu ve STL dışa aktarım internet ve API anahtarı olmadan doğrudan çalışır.
- **İsteğe Bağlı AI Anahtarı:** Taşınabilir uygulamanın yanına (`.AppImage` veya `.exe` ile aynı klasöre) veya uygulamadaki **Dosya → API Anahtarı (.env) Klasörünü Aç** menüsündeki klasöre `GEMINI_API_KEY=...` içeren bir `.env` dosyası bırakabilirsiniz.

## Sağlık ve API Uç Noktaları

- `GET /api/health` — Sunucu durumu, aktif Gemini modeli, yedek zinciri ve ortam bilgisi.
- `POST /api/generate-brick-model` — Metin ve/veya görselden 3B brick modeli üretimi (IP bazlı hız sınırı ve otomatik model yedeklemeli).
