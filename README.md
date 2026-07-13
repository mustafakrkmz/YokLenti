# YökLenti - YÖK Tez Merkezi Asistanı

YökLenti, **YÖK Ulusal Tez Merkezi** arama sonuçlarını zenginleştiren, gelişmiş filtreleme özellikleri sunan ve akademik araştırmalarınızı kolaylaştıran modern bir Chrome tarayıcı eklentisidir.

---

## ⚡ Özellikler

- **🔍 Gelişmiş Dinamik Filtreleme:** Arama sonuçlarını sayfayı yenilemeden üniversite, danışman, tez türü, dil, erişim izni (PDF'i indirilebilir olanlar) ve yıla göre anında filtreleyin.
- **⚡ Otomatik Künye Açma & Performans:** Tez detaylarını tek tek açmak yerine tek tıkla topluca açın/kapatın. Üstelik *Lazy Loading* (tembel yükleme) optimizasyonu sayesinde detaylar sadece ekranda göründüğünde yüklenir ve tarayıcıyı yormaz.
- **🎓 Mendeley & Zotero Entegrasyonu (.ris):** Her tezin yanına eklenen tek tıkla Mendeley, Zotero veya EndNote gibi kaynakça yönetim yazılımlarına aktarabileceğiniz `.ris` formatında kaynak dosyası indirin.
- **📥 Excel (CSV) ve JSON Dışa Aktarma:** Filtrelediğiniz veya arattığınız tüm tez listesini tek tıkla Excel uyumlu `.csv` veya `.json` formatında bilgisayarınıza indirin.
- **🛡️ Görsel Erişim Rozetleri:** Tezlerin PDF formatında indirilmeye açık (İzinli) mi yoksa kapalı mı (İzinsiz/TÜBESS) olduğunu satırların yanında anında görün.
- **📊 Anlık İstatistikler:** Listelenen tezlerin toplam sayısını, filtrelenmiş halini, doktora tezi sayısını ve izinli tez sayısını dinamik göstergelerle takip edin.

---

## 🛠️ Kurulum (Manuel Yükleme)

Eklenti henüz Chrome Web Mağazası'nda yayınlanmadıysa veya geliştirici olarak yüklemek istiyorsanız aşağıdaki adımları takip edebilirsiniz:

1. Bu depoyu zip olarak indirin ve bilgisayarınızda bir klasöre çıkartın (veya `git clone` ile klonlayın).
2. Google Chrome (veya Chromium tabanlı Edge/Opera) tarayıcınızı açın.
3. Adres satırına `chrome://extensions/` yazın ve gidin.
4. Sağ üst köşede bulunan **Geliştirici Modu (Developer Mode)** seçeneğini aktif hale getirin.
5. Sol üstte çıkan **Paketlenmemiş öğe yükle (Load unpacked)** butonuna tıklayın.
6. Bu projenin klasörünü (içinde `manifest.json` dosyasının bulunduğu ana dizini) seçin.
7. **YökLenti** artık aktif! [YÖK Ulusal Tez Merkezi](https://tez.yok.gov.tr/UlusalTezMerkezi/) arama sayfasını açtığınızda asistan paneli otomatik olarak karşınıza gelecektir.

---

## 📂 Proje Yapısı

Eklentinin çalışması için gerekli olan çekirdek dosyalar şunlardır:

```text
├── manifest.json        # Eklentinin tarayıcı yapılandırması
├── content.js           # YÖK tez arama sayfasını manipüle eden ana kodlar
├── content.css          # Arama sayfasına eklenen filtre paneli ve rozetlerin stilleri
├── popup.html           # Eklenti ikonuna tıklandığında açılan ayarlar menüsü
├── popup.js             # Ayarlar menüsünün mantıksal işleyişi
├── popup.css            # Ayarlar menüsünün görsel tasarımı
└── icons/               # Eklenti logoları (16x16, 48x48, 128x128)
```

---

## 🤝 Katkıda Bulunma

Projeyi geliştirmek, hata bildirmek veya yeni özellikler eklemek için bir **Issue** açabilir ya da **Pull Request** gönderebilirsiniz. 

Geliştiriciler için not:
- Projedeki `generate_icons.py` betiği eklenti ikonlarını programatik olarak çizmek için kullanılmaktadır (Pillow kütüphanesi gerektirir).
- `test.js` ve `yok_test.html` dosyaları ise yerel parse testleri için kullanılmıştır ve `.gitignore` ile yoksayılmıştır.

## 📄 Lisans

Bu proje **MIT** lisansı altında lisanslanmıştır. Daha fazla bilgi için lisans şartlarını inceleyebilirsiniz.
