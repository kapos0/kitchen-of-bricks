import type { ModelRecipe } from './types';

export interface PresetTemplate {
  id: string;
  name: string;
  tagline: string;
  category: string;
  swatchHexes: string[];
  recipe: ModelRecipe;
}

export const PRESET_TEMPLATES: PresetTemplate[] = [
  {
    id: 'minecraft-tavuk',
    name: 'Minecraft Tavuğu',
    tagline: 'Kübik gövde, kanatlar, kırmızı ibik ve sarı ayaklar',
    category: 'Oyun',
    swatchHexes: ['#F4F4F0', '#F7C927', '#D12F23', '#1C1E21', '#E8DEC8'],
    recipe: {
      id: 'minecraft-tavuk',
      title: 'Minecraft Tavuğu',
      description: 'Klasik bloklu tavuk figürü: beyaz gövde, açılı kanatlar, sarı gaga ve kırmızı ibik.',
      style: 'voxel',
      scale: 'balanced',
      parts: [
        { name: 'Sol ayak', x0: 2, x1: 3, y0: 0, y1: 0, z0: 4, z1: 6, colorId: 'yellow', operation: 'add' },
        { name: 'Sağ ayak', x0: 6, x1: 7, y0: 0, y1: 0, z0: 4, z1: 6, colorId: 'yellow', operation: 'add' },
        { name: 'Sol bacak', x0: 3, x1: 3, y0: 1, y1: 3, z0: 4, z1: 4, colorId: 'gold', operation: 'add' },
        { name: 'Sağ bacak', x0: 6, x1: 6, y0: 1, y1: 3, z0: 4, z1: 4, colorId: 'gold', operation: 'add' },
        { name: 'Ana gövde', x0: 2, x1: 7, y0: 4, y1: 9, z0: 2, z1: 9, colorId: 'white', operation: 'add' },
        { name: 'Karın altı', x0: 3, x1: 6, y0: 4, y1: 4, z0: 3, z1: 8, colorId: 'cream', operation: 'add' },
        { name: 'Kuyruk', x0: 3, x1: 6, y0: 7, y1: 10, z0: 1, z1: 2, colorId: 'white', operation: 'add' },
        { name: 'Kuyruk ucu', x0: 4, x1: 5, y0: 9, y1: 11, z0: 0, z1: 1, colorId: 'cream', operation: 'add' },
        { name: 'Sol kanat', x0: 1, x1: 1, y0: 5, y1: 8, z0: 3, z1: 7, colorId: 'cream', operation: 'add' },
        { name: 'Sağ kanat', x0: 8, x1: 8, y0: 5, y1: 8, z0: 3, z1: 7, colorId: 'cream', operation: 'add' },
        { name: 'Kafa', x0: 3, x1: 6, y0: 8, y1: 14, z0: 7, z1: 10, colorId: 'white', operation: 'add' },
        { name: 'Gaga', x0: 3, x1: 6, y0: 10, y1: 11, z0: 11, z1: 12, colorId: 'orange', operation: 'add' },
        { name: 'Sakal / İbik altı', x0: 4, x1: 5, y0: 8, y1: 9, z0: 11, z1: 11, colorId: 'red', operation: 'add' },
        { name: 'Tepe ibiği', x0: 4, x1: 5, y0: 15, y1: 16, z0: 8, z1: 9, colorId: 'red', operation: 'add' },
      ],
      details: [
        { name: 'Sol göz', x: 3, y: 12, z: 10, colorId: 'black' },
        { name: 'Sağ göz', x: 6, y: 12, z: 10, colorId: 'black' },
        { name: 'Sol göz parıltı', x: 3, y: 13, z: 10, colorId: 'cream' },
        { name: 'Sağ göz parıltı', x: 6, y: 13, z: 10, colorId: 'cream' },
      ],
    },
  },
  {
    id: 'sevimli-kedi',
    name: 'Sevimli Turuncu Kedi',
    tagline: 'Oturan tekir kedi, krem göbek, pembe kulaklar ve kıvrık kuyruk',
    category: 'Hayvan',
    swatchHexes: ['#F2741F', '#E8DEC8', '#F28CB1', '#C25214', '#1C1E21'],
    recipe: {
      id: 'sevimli-kedi',
      title: 'Sevimli Turuncu Kedi',
      description: 'Oturan pozisyonda, krem karınlı, pembe burunlu ve kıvrık kuyruklu sevimli tekir kedi.',
      style: 'chibi',
      scale: 'balanced',
      parts: [
        { name: 'Gövde', x0: 2, x1: 9, y0: 0, y1: 6, z0: 2, z1: 8, colorId: 'orange', operation: 'add' },
        { name: 'Bel kenarı sol', x0: 2, x1: 2, y0: 5, y1: 6, z0: 2, z1: 2, colorId: 'orange', operation: 'carve' },
        { name: 'Bel kenarı sağ', x0: 9, x1: 9, y0: 5, y1: 6, z0: 2, z1: 2, colorId: 'orange', operation: 'carve' },
        { name: 'Krem göbek', x0: 4, x1: 7, y0: 1, y1: 5, z0: 8, z1: 8, colorId: 'cream', operation: 'add' },
        { name: 'Sol pati', x0: 3, x1: 4, y0: 0, y1: 1, z0: 8, z1: 9, colorId: 'white', operation: 'add' },
        { name: 'Sağ pati', x0: 7, x1: 8, y0: 0, y1: 1, z0: 8, z1: 9, colorId: 'white', operation: 'add' },
        { name: 'Kuyruk tabanı', x0: 5, x1: 7, y0: 0, y1: 1, z0: 1, z1: 1, colorId: 'orange', operation: 'add' },
        { name: 'Kuyruk yükselişi', x0: 8, x1: 9, y0: 1, y1: 5, z0: 1, z1: 1, colorId: 'orange', operation: 'add' },
        { name: 'Kuyruk ucu', x0: 9, x1: 10, y0: 5, y1: 6, z0: 1, z1: 2, colorId: 'cream', operation: 'add' },
        { name: 'Kafa', x0: 1, x1: 10, y0: 7, y1: 13, z0: 2, z1: 9, colorId: 'orange', operation: 'add' },
        { name: 'Yanak ve ağızlık', x0: 3, x1: 8, y0: 7, y1: 9, z0: 9, z1: 10, colorId: 'cream', operation: 'add' },
        { name: 'Alın çizgisi orta', x0: 5, x1: 6, y0: 12, y1: 13, z0: 9, z1: 9, colorId: 'dark_orange', operation: 'add' },
        { name: 'Sırt çizgisi 1', x0: 4, x1: 7, y0: 3, y1: 4, z0: 2, z1: 2, colorId: 'dark_orange', operation: 'add' },
        { name: 'Sırt çizgisi 2', x0: 4, x1: 7, y0: 9, y1: 10, z0: 2, z1: 2, colorId: 'dark_orange', operation: 'add' },
        { name: 'Sol kulak dış', x0: 1, x1: 3, y0: 14, y1: 15, z0: 4, z1: 7, colorId: 'orange', operation: 'add' },
        { name: 'Sol kulak tepe', x0: 2, x1: 2, y0: 16, y1: 16, z0: 5, z1: 6, colorId: 'orange', operation: 'add' },
        { name: 'Sağ kulak dış', x0: 8, x1: 10, y0: 14, y1: 15, z0: 4, z1: 7, colorId: 'orange', operation: 'add' },
        { name: 'Sağ kulak tepe', x0: 9, x1: 9, y0: 16, y1: 16, z0: 5, z1: 6, colorId: 'orange', operation: 'add' },
        { name: 'Sol kulak içi', x0: 2, x1: 2, y0: 14, y1: 15, z0: 7, z1: 7, colorId: 'pink', operation: 'add' },
        { name: 'Sağ kulak içi', x0: 9, x1: 9, y0: 14, y1: 15, z0: 7, z1: 7, colorId: 'pink', operation: 'add' },
      ],
      details: [
        { name: 'Sol göz alt', x: 3, y: 10, z: 9, colorId: 'black' },
        { name: 'Sol göz üst', x: 3, y: 11, z: 9, colorId: 'black' },
        { name: 'Sağ göz alt', x: 8, y: 10, z: 9, colorId: 'black' },
        { name: 'Sağ göz üst', x: 8, y: 11, z: 9, colorId: 'black' },
        { name: 'Pembe burun sol', x: 5, y: 9, z: 10, colorId: 'pink' },
        { name: 'Pembe burun sağ', x: 6, y: 9, z: 10, colorId: 'pink' },
      ],
    },
  },
  {
    id: 'minik-penguen',
    name: 'Minik Penguen',
    tagline: 'Tombul kutup pengueni, kırmızı atkı, beyaz karın ve turuncu gaga',
    category: 'Hayvan',
    swatchHexes: ['#363A3F', '#F4F4F0', '#F2741F', '#D12F23', '#1C1E21'],
    recipe: {
      id: 'minik-penguen',
      title: 'Minik Penguen',
      description: 'Antrasit sırtlı, kırmızı atkılı, kar beyazı göbekli ve turuncu gagalı kompakt kutup pengueni.',
      style: 'blockfig',
      scale: 'compact',
      parts: [
        { name: 'Sol ayak', x0: 2, x1: 4, y0: 0, y1: 0, z0: 4, z1: 8, colorId: 'orange', operation: 'add' },
        { name: 'Sağ ayak', x0: 6, x1: 8, y0: 0, y1: 0, z0: 4, z1: 8, colorId: 'orange', operation: 'add' },
        { name: 'Gövde', x0: 2, x1: 8, y0: 1, y1: 8, z0: 2, z1: 7, colorId: 'anthracite', operation: 'add' },
        { name: 'Beyaz göbek', x0: 3, x1: 7, y0: 1, y1: 7, z0: 6, z1: 8, colorId: 'white', operation: 'add' },
        { name: 'Sol kanatçık', x0: 1, x1: 1, y0: 3, y1: 7, z0: 3, z1: 6, colorId: 'anthracite', operation: 'add' },
        { name: 'Sağ kanatçık', x0: 9, x1: 9, y0: 3, y1: 7, z0: 3, z1: 6, colorId: 'anthracite', operation: 'add' },
        { name: 'Kuyruk', x0: 4, x1: 6, y0: 1, y1: 2, z0: 1, z1: 1, colorId: 'anthracite', operation: 'add' },
        { name: 'Kafa', x0: 2, x1: 8, y0: 9, y1: 13, z0: 2, z1: 7, colorId: 'anthracite', operation: 'add' },
        { name: 'Yüz maskesi sol', x0: 3, x1: 4, y0: 9, y1: 11, z0: 7, z1: 7, colorId: 'white', operation: 'add' },
        { name: 'Yüz maskesi sağ', x0: 6, x1: 7, y0: 9, y1: 11, z0: 7, z1: 7, colorId: 'white', operation: 'add' },
        { name: 'Gaga', x0: 4, x1: 6, y0: 9, y1: 10, z0: 8, z1: 9, colorId: 'orange', operation: 'add' },
        { name: 'Kırmızı atkı', x0: 2, x1: 8, y0: 8, y1: 8, z0: 2, z1: 8, colorId: 'red', operation: 'add' },
      ],
      details: [
        { name: 'Sol göz', x: 3, y: 11, z: 7, colorId: 'black' },
        { name: 'Sağ göz', x: 7, y: 11, z: 7, colorId: 'black' },
        { name: 'Gaga ucu', x: 5, y: 10, z: 9, colorId: 'yellow' },
      ],
    },
  },
  {
    id: 'masaustu-robot',
    name: 'Masaüstü Robotu',
    tagline: 'Turkuaz ekran yüzlü, kobalt zırhlı, antenli minik dost robot',
    category: 'Uzay & Bilim',
    swatchHexes: ['#B8BDC2', '#1D5FD6', '#2EBCE6', '#D12F23', '#363A3F'],
    recipe: {
      id: 'masaustu-robot',
      title: 'Masaüstü Robotu',
      description: 'Retro-modern kobalt ve gümüş detaylı, turkuaz vizörlü ve kırmızı antenli masaüstü robotu.',
      style: 'blockfig',
      scale: 'balanced',
      parts: [
        { name: 'Sol bot', x0: 2, x1: 4, y0: 0, y1: 1, z0: 3, z1: 7, colorId: 'anthracite', operation: 'add' },
        { name: 'Sağ bot', x0: 7, x1: 9, y0: 0, y1: 1, z0: 3, z1: 7, colorId: 'anthracite', operation: 'add' },
        { name: 'Sol bacak', x0: 3, x1: 4, y0: 2, y1: 3, z0: 4, z1: 6, colorId: 'light_gray', operation: 'add' },
        { name: 'Sağ bacak', x0: 7, x1: 8, y0: 2, y1: 3, z0: 4, z1: 6, colorId: 'light_gray', operation: 'add' },
        { name: 'Gövde', x0: 2, x1: 9, y0: 4, y1: 9, z0: 3, z1: 7, colorId: 'blue', operation: 'add' },
        { name: 'Göğüs paneli', x0: 4, x1: 7, y0: 5, y1: 8, z0: 7, z1: 7, colorId: 'light_gray', operation: 'add' },
        { name: 'Sol omuz ve kol', x0: 0, x1: 1, y0: 5, y1: 8, z0: 4, z1: 6, colorId: 'light_gray', operation: 'add' },
        { name: 'Sol el', x0: 0, x1: 1, y0: 4, y1: 4, z0: 4, z1: 6, colorId: 'anthracite', operation: 'add' },
        { name: 'Sağ omuz ve kol', x0: 10, x1: 11, y0: 5, y1: 8, z0: 4, z1: 6, colorId: 'light_gray', operation: 'add' },
        { name: 'Sağ el', x0: 10, x1: 11, y0: 4, y1: 4, z0: 4, z1: 6, colorId: 'anthracite', operation: 'add' },
        { name: 'Boyun', x0: 4, x1: 7, y0: 10, y1: 10, z0: 4, z1: 6, colorId: 'anthracite', operation: 'add' },
        { name: 'Kafa', x0: 2, x1: 9, y0: 11, y1: 15, z0: 2, z1: 8, colorId: 'light_gray', operation: 'add' },
        { name: 'Vizör çerçevesi', x0: 3, x1: 8, y0: 12, y1: 14, z0: 8, z1: 8, colorId: 'anthracite', operation: 'add' },
        { name: 'Sol kulak sensörü', x0: 1, x1: 1, y0: 12, y1: 14, z0: 4, z1: 6, colorId: 'blue', operation: 'add' },
        { name: 'Sağ kulak sensörü', x0: 10, x1: 10, y0: 12, y1: 14, z0: 4, z1: 6, colorId: 'blue', operation: 'add' },
        { name: 'Anten direği', x0: 5, x1: 6, y0: 16, y1: 17, z0: 5, z1: 5, colorId: 'anthracite', operation: 'add' },
        { name: 'Anten ucu', x0: 5, x1: 6, y0: 18, y1: 18, z0: 5, z1: 5, colorId: 'red', operation: 'add' },
      ],
      details: [
        { name: 'Sol dijital göz', x: 4, y: 13, z: 8, colorId: 'cyan' },
        { name: 'Sağ dijital göz', x: 7, y: 13, z: 8, colorId: 'cyan' },
        { name: 'Güç düğmesi', x: 5, y: 7, z: 7, colorId: 'yellow' },
        { name: 'Durum ışığı', x: 6, y: 7, z: 7, colorId: 'red' },
      ],
    },
  },
  {
    id: 'minik-kaktus',
    name: 'Minik Kaktüs Saksısı',
    tagline: 'Terakota saksıda pembe çiçekli, masaüstü dekoratif kaktüs',
    category: 'Dekoratif',
    swatchHexes: ['#A66F42', '#2E8B47', '#9AC92B', '#F28CB1', '#6B3F26'],
    recipe: {
      id: 'minik-kaktus',
      title: 'Minik Kaktüs Saksısı',
      description: 'Kiremit rengi saksıda, iki kollu yeşil çöl kaktüsü ve tepesinde açmış pembe çiçek.',
      style: 'mini',
      scale: 'compact',
      parts: [
        { name: 'Saksı alt gövde', x0: 3, x1: 8, y0: 0, y1: 3, z0: 3, z1: 8, colorId: 'light_brown', operation: 'add' },
        { name: 'Saksı ağzı', x0: 2, x1: 9, y0: 4, y1: 5, z0: 2, z1: 9, colorId: 'reddish_brown', operation: 'add' },
        { name: 'Toprak', x0: 3, x1: 8, y0: 5, y1: 5, z0: 3, z1: 8, colorId: 'brown', operation: 'add' },
        { name: 'Kaktüs ana gövde', x0: 4, x1: 7, y0: 6, y1: 13, z0: 4, z1: 7, colorId: 'green', operation: 'add' },
        { name: 'Sol kol bağlantı', x0: 2, x1: 3, y0: 8, y1: 9, z0: 5, z1: 6, colorId: 'green', operation: 'add' },
        { name: 'Sol kol yükseliş', x0: 1, x1: 2, y0: 9, y1: 12, z0: 5, z1: 6, colorId: 'green', operation: 'add' },
        { name: 'Sağ kol bağlantı', x0: 8, x1: 9, y0: 9, y1: 10, z0: 5, z1: 6, colorId: 'green', operation: 'add' },
        { name: 'Sağ kol yükseliş', x0: 9, x1: 10, y0: 10, y1: 13, z0: 5, z1: 6, colorId: 'green', operation: 'add' },
        { name: 'Çiçek yaprakları', x0: 4, x1: 7, y0: 14, y1: 14, z0: 4, z1: 7, colorId: 'pink', operation: 'add' },
        { name: 'Çiçek merkezi', x0: 5, x1: 6, y0: 15, y1: 15, z0: 5, z1: 6, colorId: 'yellow', operation: 'add' },
      ],
      details: [
        { name: 'Diken vurgusu 1', x: 4, y: 10, z: 7, colorId: 'lime' },
        { name: 'Diken vurgusu 2', x: 7, y: 12, z: 7, colorId: 'lime' },
        { name: 'Diken vurgusu 3', x: 1, y: 11, z: 6, colorId: 'lime' },
        { name: 'Diken vurgusu 4', x: 10, y: 12, z: 6, colorId: 'lime' },
      ],
    },
  },
  {
    id: 'minecraft-creeper',
    name: 'Minecraft Creeper',
    tagline: 'Klasik yeşil kamuflaj bloklu gövde, dört ayak ve ikonik siyah yüz',
    category: 'Oyun',
    swatchHexes: ['#2E8B47', '#9AC92B', '#1B5A32', '#1C1E21'],
    recipe: {
      id: 'minecraft-creeper',
      title: 'Minecraft Creeper',
      description: 'Dört kısa ayaklı, iki tonlu yeşil gövdeli ve ikonik siyah piksel ifadeli Creeper figürü.',
      style: 'voxel',
      scale: 'balanced',
      parts: [
        // 4 chunky feet
        { name: 'Ön sol ayak', x0: 1, x1: 3, y0: 0, y1: 2, z0: 6, z1: 8, colorId: 'green', operation: 'add' },
        { name: 'Ön sağ ayak', x0: 5, x1: 7, y0: 0, y1: 2, z0: 6, z1: 8, colorId: 'green', operation: 'add' },
        { name: 'Arka sol ayak', x0: 1, x1: 3, y0: 0, y1: 2, z0: 1, z1: 3, colorId: 'dark_green', operation: 'add' },
        { name: 'Arka sağ ayak', x0: 5, x1: 7, y0: 0, y1: 2, z0: 1, z1: 3, colorId: 'dark_green', operation: 'add' },
        // Foot toes black accents
        { name: 'Ön tırnak sol', x0: 1, x1: 3, y0: 0, y1: 0, z0: 8, z1: 8, colorId: 'dark_green', operation: 'add' },
        { name: 'Ön tırnak sağ', x0: 5, x1: 7, y0: 0, y1: 0, z0: 8, z1: 8, colorId: 'dark_green', operation: 'add' },
        // Tall slender torso
        { name: 'Ana gövde', x0: 2, x1: 6, y0: 2, y1: 10, z0: 3, z1: 6, colorId: 'green', operation: 'add' },
        { name: 'Gövde kamuflaj 1', x0: 2, x1: 3, y0: 4, y1: 6, z0: 6, z1: 6, colorId: 'lime', operation: 'add' },
        { name: 'Gövde kamuflaj 2', x0: 5, x1: 6, y0: 7, y1: 8, z0: 6, z1: 6, colorId: 'dark_green', operation: 'add' },
        // Cube head (8x7x7)
        { name: 'Kafa', x0: 1, x1: 7, y0: 11, y1: 17, z0: 2, z1: 7, colorId: 'green', operation: 'add' },
        { name: 'Kafa üst kamuflaj', x0: 2, x1: 5, y0: 17, y1: 17, z0: 3, z1: 6, colorId: 'lime', operation: 'add' },
        // Iconic Creeper face (eyes + mouth) on front face z = 7
        { name: 'Sol göz', x0: 2, x1: 3, y0: 14, y1: 15, z0: 7, z1: 7, colorId: 'black', operation: 'add' },
        { name: 'Sağ göz', x0: 5, x1: 6, y0: 14, y1: 15, z0: 7, z1: 7, colorId: 'black', operation: 'add' },
        { name: 'Burun köprüsü', x0: 4, x1: 4, y0: 12, y1: 14, z0: 7, z1: 7, colorId: 'black', operation: 'add' },
        { name: 'Ağız sol', x0: 3, x1: 3, y0: 11, y1: 13, z0: 7, z1: 7, colorId: 'black', operation: 'add' },
        { name: 'Ağız sağ', x0: 5, x1: 5, y0: 11, y1: 13, z0: 7, z1: 7, colorId: 'black', operation: 'add' },
      ],
      details: [
        { name: 'Alın piksel 1', x: 2, y: 16, z: 7, colorId: 'lime' },
        { name: 'Alın piksel 2', x: 6, y: 16, z: 7, colorId: 'dark_green' },
        { name: 'Yanak piksel', x: 1, y: 12, z: 7, colorId: 'lime' },
      ],
    },
  },
  {
    id: 'minik-tilki',
    name: 'Kızıl Orman Tilkisi',
    tagline: 'Sivri siyah uçlu kulaklar, beyaz göğüs ve kabarık kuyruklu tilki',
    category: 'Hayvan',
    swatchHexes: ['#F2741F', '#F4F4F0', '#1C1E21', '#C25214'],
    recipe: {
      id: 'minik-tilki',
      title: 'Kızıl Orman Tilkisi',
      description: 'Oturan kızıl orman tilkisi: uzun beyaz burun, siyah uçlu kulaklar ve beyaz uçlu kabarık kuyruk.',
      style: 'chibi',
      scale: 'balanced',
      parts: [
        // Seated torso
        { name: 'Gövde', x0: 2, x1: 8, y0: 0, y1: 6, z0: 2, z1: 7, colorId: 'orange', operation: 'add' },
        { name: 'Beyaz göğüs', x0: 4, x1: 6, y0: 1, y1: 5, z0: 7, z1: 7, colorId: 'white', operation: 'add' },
        // Black front paws
        { name: 'Sol pati', x0: 2, x1: 3, y0: 0, y1: 1, z0: 7, z1: 8, colorId: 'anthracite', operation: 'add' },
        { name: 'Sağ pati', x0: 7, x1: 8, y0: 0, y1: 1, z0: 7, z1: 8, colorId: 'anthracite', operation: 'add' },
        // Fluffy curved tail
        { name: 'Kuyruk gövde', x0: 7, x1: 10, y0: 0, y1: 3, z0: 1, z1: 4, colorId: 'orange', operation: 'add' },
        { name: 'Kuyruk ucu beyaz', x0: 9, x1: 10, y0: 1, y1: 3, z0: 4, z1: 6, colorId: 'white', operation: 'add' },
        // Head
        { name: 'Kafa üst', x0: 1, x1: 9, y0: 7, y1: 12, z0: 2, z1: 8, colorId: 'orange', operation: 'add' },
        { name: 'Beyaz yanak bandı', x0: 1, x1: 9, y0: 7, y1: 8, z0: 7, z1: 8, colorId: 'white', operation: 'add' },
        // Protruding fox snout
        { name: 'Uzun burun üst', x0: 4, x1: 6, y0: 8, y1: 9, z0: 9, z1: 10, colorId: 'orange', operation: 'add' },
        { name: 'Uzun burun alt', x0: 4, x1: 6, y0: 7, y1: 7, z0: 9, z1: 10, colorId: 'white', operation: 'add' },
        // Tall pointed ears with dark tips
        { name: 'Sol kulak alt', x0: 1, x1: 3, y0: 13, y1: 14, z0: 4, z1: 6, colorId: 'orange', operation: 'add' },
        { name: 'Sol kulak uç', x0: 2, x1: 2, y0: 15, y1: 16, z0: 4, z1: 6, colorId: 'anthracite', operation: 'add' },
        { name: 'Sağ kulak alt', x0: 7, x1: 9, y0: 13, y1: 14, z0: 4, z1: 6, colorId: 'orange', operation: 'add' },
        { name: 'Sağ kulak uç', x0: 8, x1: 8, y0: 15, y1: 16, z0: 4, z1: 6, colorId: 'anthracite', operation: 'add' },
      ],
      details: [
        { name: 'Sol göz', x: 2, y: 10, z: 8, colorId: 'black' },
        { name: 'Sağ göz', x: 8, y: 10, z: 8, colorId: 'black' },
        { name: 'Burun ucu', x: 5, y: 9, z: 10, colorId: 'black' },
      ],
    },
  },
  {
    id: 'sevimli-panda',
    name: 'Bambu Yiyen Panda',
    tagline: 'Siyah-beyaz oturan panda, yuvarlak kulaklar ve yeşil bambu sapı',
    category: 'Hayvan',
    swatchHexes: ['#F4F4F0', '#1C1E21', '#2E8B47', '#9AC92B'],
    recipe: {
      id: 'sevimli-panda',
      title: 'Bambu Yiyen Panda',
      description: 'Siyah göz halkaları, yuvarlak kulakları ve elinde yeşil bambu dalıyla oturan sevimli panda.',
      style: 'blockfig',
      scale: 'balanced',
      parts: [
        // Seated black legs
        { name: 'Sol ayak', x0: 1, x1: 3, y0: 0, y1: 2, z0: 6, z1: 8, colorId: 'black', operation: 'add' },
        { name: 'Sağ ayak', x0: 7, x1: 9, y0: 0, y1: 2, z0: 6, z1: 8, colorId: 'black', operation: 'add' },
        // White plump belly
        { name: 'Gövde beyaz', x0: 2, x1: 8, y0: 0, y1: 5, z0: 2, z1: 7, colorId: 'white', operation: 'add' },
        // Black shoulder band & arms
        { name: 'Omuz kuşağı', x0: 2, x1: 8, y0: 5, y1: 6, z0: 2, z1: 7, colorId: 'black', operation: 'add' },
        { name: 'Sol kol', x0: 1, x1: 1, y0: 3, y1: 6, z0: 4, z1: 7, colorId: 'black', operation: 'add' },
        { name: 'Sağ kol', x0: 9, x1: 9, y0: 3, y1: 6, z0: 4, z1: 7, colorId: 'black', operation: 'add' },
        // Bamboo shoot in right paw
        { name: 'Bambu sapı', x0: 9, x1: 9, y0: 0, y1: 8, z0: 8, z1: 8, colorId: 'green', operation: 'add' },
        { name: 'Bambu yaprağı', x0: 10, x1: 10, y0: 7, y1: 8, z0: 8, z1: 8, colorId: 'lime', operation: 'add' },
        // Big white head
        { name: 'Kafa', x0: 1, x1: 9, y0: 7, y1: 13, z0: 2, z1: 8, colorId: 'white', operation: 'add' },
        // Round black ears
        { name: 'Sol kulak', x0: 1, x1: 3, y0: 14, y1: 15, z0: 4, z1: 6, colorId: 'black', operation: 'add' },
        { name: 'Sağ kulak', x0: 7, x1: 9, y0: 14, y1: 15, z0: 4, z1: 6, colorId: 'black', operation: 'add' },
        // Black eye patches
        { name: 'Sol göz halkası', x0: 2, x1: 3, y0: 10, y1: 11, z0: 8, z1: 8, colorId: 'black', operation: 'add' },
        { name: 'Sağ göz halkası', x0: 7, x1: 8, y0: 10, y1: 11, z0: 8, z1: 8, colorId: 'black', operation: 'add' },
        // Snout
        { name: 'Ağızlık', x0: 4, x1: 6, y0: 8, y1: 9, z0: 9, z1: 9, colorId: 'white', operation: 'add' },
      ],
      details: [
        { name: 'Burun', x: 5, y: 9, z: 9, colorId: 'black' },
        { name: 'Sol göz parıltı', x: 3, y: 11, z: 8, colorId: 'white' },
        { name: 'Sağ göz parıltı', x: 7, y: 11, z: 8, colorId: 'white' },
      ],
    },
  },
  {
    id: 'minik-astronot',
    name: 'Minik Astronot',
    tagline: 'Altın vizörlü kask, beyaz uzay kıyafeti ve sırt oksijen çantası',
    category: 'Uzay & Bilim',
    swatchHexes: ['#F4F4F0', '#D4A024', '#1D5FD6', '#D12F23', '#5E646A'],
    recipe: {
      id: 'minik-astronot',
      title: 'Minik Astronot',
      description: 'Altın aynalı kask vizörü, yaşam destek sırt çantası ve kontrol panelli minik astronot.',
      style: 'blockfig',
      scale: 'balanced',
      parts: [
        // Space boots
        { name: 'Sol bot', x0: 2, x1: 4, y0: 0, y1: 1, z0: 4, z1: 8, colorId: 'dark_gray', operation: 'add' },
        { name: 'Sağ bot', x0: 6, x1: 8, y0: 0, y1: 1, z0: 4, z1: 8, colorId: 'dark_gray', operation: 'add' },
        // Legs
        { name: 'Sol bacak', x0: 2, x1: 4, y0: 2, y1: 3, z0: 4, z1: 7, colorId: 'white', operation: 'add' },
        { name: 'Sağ bacak', x0: 6, x1: 8, y0: 2, y1: 3, z0: 4, z1: 7, colorId: 'white', operation: 'add' },
        // Torso
        { name: 'Uzay kıyafeti gövde', x0: 2, x1: 8, y0: 4, y1: 9, z0: 4, z1: 7, colorId: 'white', operation: 'add' },
        // Backpack life support
        { name: 'Sırt oksijen çantası', x0: 3, x1: 7, y0: 4, y1: 10, z0: 2, z1: 3, colorId: 'light_gray', operation: 'add' },
        // Arms
        { name: 'Sol kol', x0: 0, x1: 1, y0: 5, y1: 8, z0: 4, z1: 6, colorId: 'white', operation: 'add' },
        { name: 'Sol eldiven', x0: 0, x1: 1, y0: 4, y1: 4, z0: 4, z1: 6, colorId: 'dark_gray', operation: 'add' },
        { name: 'Sağ kol', x0: 9, x1: 10, y0: 5, y1: 8, z0: 4, z1: 6, colorId: 'white', operation: 'add' },
        { name: 'Sağ eldiven', x0: 9, x1: 10, y0: 4, y1: 4, z0: 4, z1: 6, colorId: 'dark_gray', operation: 'add' },
        // Collar ring
        { name: 'Boyun halkası', x0: 3, x1: 7, y0: 9, y1: 9, z0: 4, z1: 7, colorId: 'red', operation: 'add' },
        // Helmet
        { name: 'Kask', x0: 1, x1: 9, y0: 10, y1: 16, z0: 2, z1: 8, colorId: 'white', operation: 'add' },
        // Golden reflective visor
        { name: 'Altın vizör', x0: 2, x1: 8, y0: 11, y1: 14, z0: 8, z1: 9, colorId: 'gold', operation: 'add' },
        // Chest control module
        { name: 'Göğüs paneli', x0: 4, x1: 6, y0: 6, y1: 8, z0: 8, z1: 8, colorId: 'light_gray', operation: 'add' },
      ],
      details: [
        { name: 'Vizör parıltı', x: 3, y: 14, z: 9, colorId: 'yellow' },
        { name: 'Göğüs kırmızı düğme', x: 4, y: 7, z: 8, colorId: 'red' },
        { name: 'Göğüs mavi düğme', x: 6, y: 7, z: 8, colorId: 'blue' },
      ],
    },
  },
  {
    id: 'uzay-roketi',
    name: 'Klasik Uzay Roketi',
    tagline: 'Kırmızı kanatlı, cam bölmeli ve alev nozüllü masaüstü roketi',
    category: 'Uzay & Bilim',
    swatchHexes: ['#F4F4F0', '#D12F23', '#2EBCE6', '#F2741F', '#5E646A'],
    recipe: {
      id: 'uzay-roketi',
      title: 'Klasik Uzay Roketi',
      description: 'Dört kırmızı kanat üzerine oturan beyaz gövdeli, turkuaz pencereli ve turuncu motor çıkışlı roket.',
      style: 'mini',
      scale: 'balanced',
      parts: [
        // 4 Red launch fins firmly grounded at y=0
        { name: 'Sol kanat', x0: 0, x1: 2, y0: 0, y1: 5, z0: 4, z1: 5, colorId: 'red', operation: 'add' },
        { name: 'Sağ kanat', x0: 7, x1: 9, y0: 0, y1: 5, z0: 4, z1: 5, colorId: 'red', operation: 'add' },
        { name: 'Ön kanat', x0: 4, x1: 5, y0: 0, y1: 5, z0: 7, z1: 9, colorId: 'red', operation: 'add' },
        { name: 'Arka kanat', x0: 4, x1: 5, y0: 0, y1: 5, z0: 0, z1: 2, colorId: 'red', operation: 'add' },
        // Engine nozzle & flame base
        { name: 'Motor çıkışı', x0: 3, x1: 6, y0: 1, y1: 2, z0: 3, z1: 6, colorId: 'dark_gray', operation: 'add' },
        { name: 'Motor alevi', x0: 4, x1: 5, y0: 0, y1: 1, z0: 4, z1: 5, colorId: 'orange', operation: 'add' },
        // Main fuselage
        { name: 'Ana gövde alt', x0: 3, x1: 6, y0: 3, y1: 12, z0: 3, z1: 6, colorId: 'white', operation: 'add' },
        { name: 'Gövde orta genişleme', x0: 2, x1: 7, y0: 5, y1: 10, z0: 3, z1: 6, colorId: 'white', operation: 'add' },
        { name: 'Gövde orta derinlik', x0: 3, x1: 6, y0: 5, y1: 10, z0: 2, z1: 7, colorId: 'white', operation: 'add' },
        // Porthole window front & back
        { name: 'Ön pencere çerçeve', x0: 4, x1: 5, y0: 7, y1: 9, z0: 7, z1: 7, colorId: 'dark_gray', operation: 'add' },
        { name: 'Ön pencere camı', x0: 4, x1: 5, y0: 8, y1: 8, z0: 7, z1: 7, colorId: 'cyan', operation: 'add' },
        // Red nose cone stepped taper
        { name: 'Burun tabanı', x0: 3, x1: 6, y0: 13, y1: 14, z0: 3, z1: 6, colorId: 'red', operation: 'add' },
        { name: 'Burun ucu', x0: 4, x1: 5, y0: 15, y1: 17, z0: 4, z1: 5, colorId: 'red', operation: 'add' },
      ],
      details: [
        { name: 'Pencere parıltı', x: 4, y: 8, z: 7, colorId: 'ice_blue' },
        { name: 'Alev çekirdek', x: 4, y: 0, z: 5, colorId: 'yellow' },
      ],
    },
  },
  {
    id: 'bebek-dinozor',
    name: 'Yeşil Bebek Dinozor',
    tagline: 'Krem karınlı, sırt dikenli ve minik kollu sevimli T-Rex figürü',
    category: 'Hayvan',
    swatchHexes: ['#2E8B47', '#E8DEC8', '#1B5A32', '#9AC92B', '#1C1E21'],
    recipe: {
      id: 'bebek-dinozor',
      title: 'Yeşil Bebek Dinozor',
      description: 'Koyu yeşil sırt dikenleri, krem karnı ve büyük sevimli başıyla ayakta duran bebek dinozor.',
      style: 'chibi',
      scale: 'balanced',
      parts: [
        // Sturdy feet & legs
        { name: 'Sol ayak', x0: 1, x1: 3, y0: 0, y1: 1, z0: 4, z1: 7, colorId: 'green', operation: 'add' },
        { name: 'Sağ ayak', x0: 6, x1: 8, y0: 0, y1: 1, z0: 4, z1: 7, colorId: 'green', operation: 'add' },
        // Body
        { name: 'Ana gövde', x0: 2, x1: 7, y0: 2, y1: 7, z0: 3, z1: 8, colorId: 'green', operation: 'add' },
        { name: 'Krem karın', x0: 3, x1: 6, y0: 2, y1: 6, z0: 8, z1: 8, colorId: 'cream', operation: 'add' },
        // Tail tapering back
        { name: 'Kuyruk tabanı', x0: 3, x1: 6, y0: 2, y1: 5, z0: 1, z1: 2, colorId: 'green', operation: 'add' },
        { name: 'Kuyruk ucu', x0: 4, x1: 5, y0: 3, y1: 4, z0: 0, z1: 0, colorId: 'green', operation: 'add' },
        // Tiny T-Rex arms
        { name: 'Sol minik kol', x0: 1, x1: 1, y0: 5, y1: 6, z0: 7, z1: 8, colorId: 'lime', operation: 'add' },
        { name: 'Sağ minik kol', x0: 8, x1: 8, y0: 5, y1: 6, z0: 7, z1: 8, colorId: 'lime', operation: 'add' },
        // Big Chibi Dino Head
        { name: 'Kafa arka', x0: 2, x1: 7, y0: 8, y1: 13, z0: 4, z1: 9, colorId: 'green', operation: 'add' },
        { name: 'Çene ve burun', x0: 2, x1: 7, y0: 8, y1: 11, z0: 10, z1: 11, colorId: 'green', operation: 'add' },
        { name: 'Alt çene krem', x0: 3, x1: 6, y0: 8, y1: 8, z0: 10, z1: 11, colorId: 'cream', operation: 'add' },
        // Dorsal spikes along head, back, tail
        { name: 'Tepe dikeni', x0: 4, x1: 5, y0: 14, y1: 14, z0: 5, z1: 7, colorId: 'dark_green', operation: 'add' },
        { name: 'Ense dikeni', x0: 4, x1: 5, y0: 10, y1: 12, z0: 3, z1: 3, colorId: 'dark_green', operation: 'add' },
        { name: 'Sırt dikeni', x0: 4, x1: 5, y0: 6, y1: 7, z0: 2, z1: 2, colorId: 'dark_green', operation: 'add' },
      ],
      details: [
        { name: 'Sol göz', x: 2, y: 12, z: 9, colorId: 'black' },
        { name: 'Sağ göz', x: 7, y: 12, z: 9, colorId: 'black' },
        { name: 'Burun deliği sol', x: 3, y: 11, z: 11, colorId: 'dark_green' },
        { name: 'Burun deliği sağ', x: 6, y: 11, z: 11, colorId: 'dark_green' },
      ],
    },
  },
  {
    id: 'mantar-evi',
    name: 'Kırmızı Mantar Evi',
    tagline: 'Beyaz benekli kırmızı kubbe şapkalı, ahşap kapılı masalsı ev',
    category: 'Dekoratif',
    swatchHexes: ['#D12F23', '#F4F4F0', '#E8DEC8', '#6B3F26', '#2E8B47'],
    recipe: {
      id: 'mantar-evi',
      title: 'Kırmızı Mantar Evi',
      description: 'Yeşil çimen taban üzerinde krem duvarlı, kahverengi kapılı ve beyaz benekli kırmızı mantar evi.',
      style: 'mini',
      scale: 'balanced',
      parts: [
        // Grass base
        { name: 'Çimen taban', x0: 1, x1: 10, y0: 0, y1: 0, z0: 1, z1: 10, colorId: 'green', operation: 'add' },
        // Cream cottage stalk
        { name: 'Ev gövdesi', x0: 3, x1: 8, y0: 1, y1: 6, z0: 3, z1: 8, colorId: 'cream', operation: 'add' },
        // Wooden door
        { name: 'Ahşap kapı', x0: 5, x1: 6, y0: 1, y1: 4, z0: 8, z1: 8, colorId: 'brown', operation: 'add' },
        // Stepped red mushroom cap dome
        { name: 'Şapka alt etek', x0: 1, x1: 10, y0: 7, y1: 8, z0: 1, z1: 10, colorId: 'red', operation: 'add' },
        { name: 'Şapka orta kubbe', x0: 2, x1: 9, y0: 9, y1: 10, z0: 2, z1: 9, colorId: 'red', operation: 'add' },
        { name: 'Şapka tepe', x0: 3, x1: 8, y0: 11, y1: 12, z0: 3, z1: 8, colorId: 'red', operation: 'add' },
        // Chimney
        { name: 'Baca', x0: 8, x1: 9, y0: 11, y1: 13, z0: 4, z1: 5, colorId: 'light_brown', operation: 'add' },
        // White spots on mushroom cap
        { name: 'Ön benek sol', x0: 2, x1: 3, y0: 8, y1: 9, z0: 9, z1: 10, colorId: 'white', operation: 'add' },
        { name: 'Ön benek sağ', x0: 8, x1: 9, y0: 8, y1: 8, z0: 10, z1: 10, colorId: 'white', operation: 'add' },
        { name: 'Tepe benek', x0: 5, x1: 6, y0: 12, y1: 12, z0: 5, z1: 6, colorId: 'white', operation: 'add' },
        { name: 'Yan benek sol', x0: 1, x1: 1, y0: 8, y1: 8, z0: 5, z1: 6, colorId: 'white', operation: 'add' },
        { name: 'Yan benek sağ', x0: 10, x1: 10, y0: 8, y1: 8, z0: 5, z1: 6, colorId: 'white', operation: 'add' },
      ],
      details: [
        { name: 'Kapı kolu', x: 6, y: 2, z: 8, colorId: 'gold' },
        { name: 'Yan pencere sol', x: 3, y: 4, z: 6, colorId: 'yellow' },
        { name: 'Yan pencere sağ', x: 8, y: 4, z: 6, colorId: 'yellow' },
      ],
    },
  },
  {
    id: 'minik-baykus',
    name: 'Bilge Minik Baykuş',
    tagline: 'Büyük sarı gözler, kahverengi tüyler ve minik kulak püskülleri',
    category: 'Hayvan',
    swatchHexes: ['#6B3F26', '#D2B486', '#F7C927', '#F2741F', '#1C1E21'],
    recipe: {
      id: 'minik-baykus',
      title: 'Bilge Minik Baykuş',
      description: 'Kocaman sarı gözlü, kum kahvesi göbekli ve kulak püsküllü sevimli masaüstü baykuşu.',
      style: 'blockfig',
      scale: 'compact',
      parts: [
        // Orange talons
        { name: 'Sol pençe', x0: 2, x1: 3, y0: 0, y1: 0, z0: 4, z1: 6, colorId: 'orange', operation: 'add' },
        { name: 'Sağ pençe', x0: 6, x1: 7, y0: 0, y1: 0, z0: 4, z1: 6, colorId: 'orange', operation: 'add' },
        // Oval brown body
        { name: 'Gövde', x0: 2, x1: 7, y0: 1, y1: 11, z0: 2, z1: 6, colorId: 'brown', operation: 'add' },
        // Tan speckled belly
        { name: 'Göbek tüyleri', x0: 3, x1: 6, y0: 2, y1: 6, z0: 6, z1: 7, colorId: 'tan', operation: 'add' },
        // Folded side wings
        { name: 'Sol kanat', x0: 1, x1: 1, y0: 2, y1: 7, z0: 3, z1: 5, colorId: 'light_brown', operation: 'add' },
        { name: 'Sağ kanat', x0: 8, x1: 8, y0: 2, y1: 7, z0: 3, z1: 5, colorId: 'light_brown', operation: 'add' },
        // Big yellow eyes frame
        { name: 'Sol göz halkası', x0: 2, x1: 4, y0: 8, y1: 10, z0: 6, z1: 7, colorId: 'yellow', operation: 'add' },
        { name: 'Sağ göz halkası', x0: 5, x1: 7, y0: 8, y1: 10, z0: 6, z1: 7, colorId: 'yellow', operation: 'add' },
        // Beak
        { name: 'Gaga', x0: 4, x1: 5, y0: 7, y1: 8, z0: 7, z1: 8, colorId: 'orange', operation: 'add' },
        // Ear tufts
        { name: 'Sol kulak püskülü', x0: 1, x1: 2, y0: 12, y1: 13, z0: 3, z1: 5, colorId: 'brown', operation: 'add' },
        { name: 'Sağ kulak püskülü', x0: 7, x1: 8, y0: 12, y1: 13, z0: 3, z1: 5, colorId: 'brown', operation: 'add' },
      ],
      details: [
        { name: 'Sol göz bebeği', x: 3, y: 9, z: 7, colorId: 'black' },
        { name: 'Sağ göz bebeği', x: 6, y: 9, z: 7, colorId: 'black' },
        { name: 'Göbek deseni 1', x: 4, y: 4, z: 7, colorId: 'light_brown' },
        { name: 'Göbek deseni 2', x: 5, y: 5, z: 7, colorId: 'light_brown' },
      ],
    },
  },
  {
    id: 'retro-arcade',
    name: 'Mini Arcade Makinesi',
    tagline: 'Mavi kabin, turkuaz oyun ekranı, kırmızı joystick ve tuş takımı',
    category: 'Oyun',
    swatchHexes: ['#1D5FD6', '#1C1E21', '#2EBCE6', '#D12F23', '#F7C927'],
    recipe: {
      id: 'retro-arcade',
      title: 'Mini Arcade Makinesi',
      description: 'Retro masaüstü atari kabini: turkuaz piksel ekran, kırmızı joystick, sarı tuşlar ve ışıklı üst tabela.',
      style: 'mini',
      scale: 'balanced',
      parts: [
        // Lower cabinet base
        { name: 'Alt kabin', x0: 2, x1: 8, y0: 0, y1: 6, z0: 2, z1: 7, colorId: 'blue', operation: 'add' },
        { name: 'Jeton kapağı', x0: 4, x1: 6, y0: 2, y1: 4, z0: 7, z1: 7, colorId: 'anthracite', operation: 'add' },
        // Control deck protruding forward
        { name: 'Kontrol tablası', x0: 2, x1: 8, y0: 6, y1: 7, z0: 7, z1: 9, colorId: 'anthracite', operation: 'add' },
        // Upper monitor cabinet
        { name: 'Üst yan duvarlar', x0: 2, x1: 8, y0: 7, y1: 13, z0: 2, z1: 6, colorId: 'blue', operation: 'add' },
        // Screen recessed bezel + glowing cyan screen (leaves crisp 1-stud black bezel on left/right/top/bottom)
        { name: 'Ekran çerçevesi', x0: 3, x1: 7, y0: 8, y1: 12, z0: 6, z1: 6, colorId: 'black', operation: 'add' },
        { name: 'Oyun ekranı', x0: 4, x1: 6, y0: 9, y1: 11, z0: 6, z1: 6, colorId: 'cyan', operation: 'add' },
        // Top marquee header overhang
        { name: 'Üst tabela kabini', x0: 2, x1: 8, y0: 13, y1: 15, z0: 2, z1: 8, colorId: 'blue', operation: 'add' },
        { name: 'Işıklı tabela önü', x0: 3, x1: 7, y0: 13, y1: 14, z0: 8, z1: 8, colorId: 'yellow', operation: 'add' },
        // Red Joystick
        { name: 'Joystick kolu', x0: 3, x1: 3, y0: 8, y1: 8, z0: 8, z1: 8, colorId: 'red', operation: 'add' },
      ],
      details: [
        { name: 'Sarı tuş', x: 6, y: 7, z: 8, colorId: 'yellow' },
        { name: 'Kırmızı tuş', x: 7, y: 7, z: 8, colorId: 'red' },
        { name: 'Jeton ışığı', x: 5, y: 3, z: 7, colorId: 'red' },
        { name: 'Ekran piksel gemi', x: 5, y: 10, z: 6, colorId: 'white' },
      ],
    },
  },
];
