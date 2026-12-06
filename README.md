# Brick'kitchen — 3B Brick Tasarım ve Baskı Atölyesi

Fotoğraftan, şeffaf PNG görsellerden veya Türkçe/İngilizce metin tariflerinden 3B yazıcıda basılabilir, ekonomik filamentli LEGO/brick figür ve 2B mozaik tasarımları üreten; katmanlı montaj kılavuzu, canlı voksel editörü, parçalı/monolitik STL üreticisi ve 3B yazıcı tabla önizleyicisi içeren web uygulaması.

## Özellikler

- **Stüdyo (AI + Çevrimdışı Yerel 2B/3B Motor):**
  - Gemini multimodal 3B tarif üretimi (otomatik model yedekleme zinciri: `gemini-3.6-flash` → `gemini-4-hydrogen` → `gemini-3.5-flash-lite`).
  - AI olmadan anında çalışan gelişmiş **Yerel 3B** ve **2B Mozaik** görsel dönüştürücü (Oklab algısal renk eşleme, yüksek kontrastlı göz/detay koruma, ince aksesuar derinliği ve 4 tasarım stili).
  - 14 hazır 3B örnek model, 3B ↔ 2B anlık geçiş, ekonomik iç boşaltma kabuğu ve desteksiz 45° yandan geçmeli kırlangıç kilitleri.
- **Montaj Kılavuzu:** Adım adım tuğla/katman animasyonu, 2B üstten yerleşim planı, parça kutusu ve yazdırılabilir HTML/PDF kitapçık dışa aktarımı.
- **Katman Editörü:** 40 renkli PLA filament paleti, fırça/silgi/doldur/damlalık araçları, X ekseni simetri, geri/ileri alma (Ctrl+Z / Ctrl+Y).
- **Baskı & STL:**
  - **Mod A (Parçalı LEGO Brick):** Renk bazlı baskı tablaları, 8 mm / 6 mm ölçek, geçme toleransı, tabla parça aralığı, yandan kilit geometrisi, toplu ZIP paketi (STL + CSV BOM + Montaj Kitapçığı).
  - **Mod B (Monolitik STL):** Tek parça kabuk STL, sarkma (overhang) analizi ve kırılabilir konik otomatik destek direkleri.
- **Yazıcı Önizleme:** `Baskı & STL` sekmesindeki tüm ayarlarla canlı iki yönlü eşlenen 3B yazıcı tablası önizlemesi, renk tablası seçici, Mod B destek direği görselleştirmesi, sığma kontrolü, gramaj/maliyet hesabı ve harici `.STL` analizi.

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
pnpm pack:linux       # release/Brick-kitchen-1.0.0-linux-x64.AppImage üretir
pnpm pack:win         # release/Brick-kitchen-1.0.0-windows-portable-x64.exe üretir
pnpm pack:all         # Hem Linux AppImage hem Windows taşınabilir .exe üretir
```

- **Çevrimdışı Kullanım:** Yerel 3B/2B motorlar, tüm hazır modeller, katman editörü, montaj kılavuzu ve STL dışa aktarım internet ve API anahtarı olmadan doğrudan çalışır.
- **İsteğe Bağlı AI Anahtarı:** Taşınabilir uygulamanın yanına (`.AppImage` veya `.exe` ile aynı klasöre) veya uygulamadaki **Dosya → API Anahtarı (.env) Klasörünü Aç** menüsündeki klasöre `GEMINI_API_KEY=...` içeren bir `.env` dosyası bırakabilirsiniz.

## Sağlık ve API Uç Noktaları

- `GET /api/health` — Sunucu durumu, aktif Gemini modeli, yedek zinciri ve ortam bilgisi.
- `POST /api/generate-brick-model` — Metin ve/veya görselden 3B brick modeli üretimi (IP bazlı hız sınırı ve otomatik model yedeklemeli).
