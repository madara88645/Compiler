# Prompt Compiler

**Ajanına hangi bilgileri vermen gerçekten işe yarıyor?** Aynı görevi yalnızca prompt ile, proje bilgileri ekleyerek ve bir skill kullanarak dene. Hangi hataların düzeldiğine bak. İşini gören en sade düzeni seç.

[Agent Lab’i dene](https://prcompiler.com/lab?lang=tr) · [Compiler’ı aç](https://prcompiler.com/?lang=tr) · [Türkçe deneme rehberi](docs/agent-lab-tr.md) · [English](README.md)

[![Prompt Compiler ürün turunu izle](web/public/tour/cover.jpg)](https://prcompiler.com/tour?lang=tr)

[75 saniyelik turu izle](https://prcompiler.com/tour?lang=tr) · [MP4’ü indir](https://github.com/madara88645/Compiler/raw/refs/heads/main/web/public/tour/compiler.mp4) · [Türkçe altyazıyı indir](web/public/tour/tr.vtt)

Uygulama ilk açılışta İngilizcedir. Sol menünün altındaki dil listesinden **Türkçe** seçersen tarayıcın tercihini hatırlar. Telefonda önce menüyü aç. Bu sayfadaki bağlantılar Türkçe arayüzü ve Türkçe altyazıları açar. Kayıtlı tercihini değiştirmez.

## Projen olmasa da deneyebilirsin

[Hazır örneği aç](https://prcompiler.com/lab?lang=tr). Üyeliğe veya API anahtarına ihtiyacın yok. Görevimiz kullanıcıya çevrimdışı aramayı anlatan kısa bir sürüm notu yazmak.

| Girdi | Örnekte ne var? |
| --- | --- |
| **Prompt** | Çevrimdışı aramayı nasıl açacağımızı ve verinin nerede kaldığını anlat. |
| **Bağlam** | Özellik 2.4 sürümünde geldi. Kısayolu Ctrl + K. Dizin cihazda tutuluyor. |
| **Beceri** | Sürümle başla, özelliği adlandır, kısayolu ver ve gizlilik bilgisini “cihazda” ifadesiyle açıkla. |

Agent Lab her yanıtta aynı dört ifadeyi arıyor. Bir çubuğa tıklayıp yazılan yanıtı ve hangi ölçütlerin karşılandığını görebilirsin.

| Deneme | Örnek A | Örnek B |
| --- | ---: | ---: |
| Sadece prompt | 1/4 | 2/4 |
| Prompt ve bağlam | 3/4 | 4/4 |
| Prompt ve skill | 2/4 | 1/4 |
| Üçü birlikte | 4/4 | 4/4 |

**Bu örnekte B için bağlam yetiyor.** A ise son ölçütü skill eklenince karşılıyor. Bunlar [kurgusal örnek yanıtlar](web/lib/lab/example.ts). Kendi ajanında aynı sonucu beklemeden önce görevini birkaç kez dene. Otomatik kontrol, aynı anlamı farklı kelimelerle veren bir yanıtı kaçırabilir.

<details>
<summary>Sayfadan ayrılmadan kısa önizlemeyi izle</summary>

[![Prompt, bağlam ve skill girildikten sonra örnek sonuçları inceleme](docs/images/demo.gif)](https://prcompiler.com/tour?lang=tr)

</details>

## İki gerçek deneme fikri

**[Toplantı notlarını iş listesine çevir](https://prcompiler.com/lab?task=meeting-notes&lang=tr)**

Fiyat kontrolünü kimin yapacağı belli değil. Bora’nın önerisi henüz onaylanmadı. Asistan eksik bilgileri uyduruyor mu? Bir öneriyi kesinleşmiş iş gibi yazıyor mu? Bağlam ve skill ekledikten sonra aynı hataların sürüp sürmediğine bak.

**[Mobil menüdeki hatayı planla](https://prcompiler.com/lab?task=mobile-menu&lang=tr)**

Ajanın masaüstü menüyü ve imza niteliğindeki P logosunu koruması gerekiyor. Yalnızca mobil menüye odaklanan bir düzeltme planı ve klavye testi iste. Hangi girdinin gereksiz bir değişikliği önlediğini kontrol et.

### İlk deneme listesi

- [ ] Bir alıştırma aç. **Başarı ölçütleri** alanındaki ölçütleri oku. Başında `?` olanları kendin değerlendirirsin. `!` ile başlayan ifade yanıtta bulunmamalı.
- [ ] **Yanıtları kaydet → Girdiyi kopyala** ile ilk isteği kopyala. Kullandığın asistanda yeni sohbet açıp çalıştır.
- [ ] Yanıtı **Ajan çıktısı** alanına yapıştır. Gereken yerlerde **Geçti** veya **Kaldı** seç.
- [ ] **Sonraki deneme** ile ilerle. Dört koşulu da aynı modelde, ayrı sohbetlerde dene.
- [ ] **+ Bağlam** ile **Bağlam + beceriler** sonuçlarını karşılaştır. Ek talimatın hangi hatayı düzelttiğini kontrol et. Sonuç yakınsa tekrarla.
- [ ] Sonuçlar için **Kaydet** düğmesine bas. Başka bilgisayara geçmeden önce yedek al.

Bir ajanın `SKILL.md` dosyasını kendiliğinden bulup bulmadığını ölçmek için dosyayı hedef projeye kur ve ajan kaydındaki kanıtı incele. Metni doğrudan prompt’a eklemek yalnızca talimatın etkisini sınar. Ayrıntılar için [uygulamalı rehberi](docs/agent-lab-tr.md) ve [hazır deneyleri](docs/evaluations/compiler-starter-tr.json) kullan.

## Araçlar

| Amaç | Ekran | Görsel |
| --- | --- | --- |
| Dağınık isteği sistem talimatına, göreve ve plana dönüştürmek | [Derleyici](https://prcompiler.com/?lang=tr) | [Çıktı](docs/images/compiler.jpg) |
| Birden çok ajanı aynı ölçütlerle karşılaştırmak | [Agent Lab](https://prcompiler.com/lab?lang=tr) | [Karşılaştırma](docs/images/agent-lab.jpg) |
| Tekrarları çıkarıp korunan koşulları görmek | [Token iyileştirici](https://prcompiler.com/optimizer?lang=tr) | [Farklar](docs/images/token-optimizer.jpg) |
| Hangi yanıtın hangi prompt’tan geldiğini görmeden puanlamak | [Karşılaştırma](https://prcompiler.com/benchmark?lang=tr) | [Yanıtlar](docs/images/benchmark.jpg) |
| Ajanın görevini, sınırlarını ve işi kime devredeceğini tanımlamak | [Ajan oluşturucu](https://prcompiler.com/agentic-coding/agents?lang=tr) | [Ajan dosyaları](docs/images/agent-generator.jpg) |
| Tekrarlanan bir iş için skill hazırlayıp hangi isteklerde çalıştığını sınamak | [Beceri oluşturucu](https://prcompiler.com/agentic-coding/skills?lang=tr) | [Skill dosyaları](docs/images/skill-generator.jpg) |

[Proje hafızası](https://prcompiler.com/workspace?lang=tr) proje kararlarını ve denemelerini saklar. [İnceleme merkezi](https://prcompiler.com/review?lang=tr) kod değişikliklerini kabul ölçütleriyle karşılaştırmana yardımcı olur. Tarayıcı verilerini silmeden önce **Yedek al** ile yedek al.

## Bilgisayarında çalıştır

Python 3.10 veya üzeri ve Node.js 22 veya üzeri kullan. Depo zaten bilgisayarındaysa proje klasörüne girip ilk iki komutu atla.

```sh
git clone https://github.com/madara88645/Compiler.git
cd Compiler
python -m venv .venv
source .venv/bin/activate
python -m pip install -e .
npm --prefix web ci
npm --prefix web run build
promptc studio
```

Windows PowerShell’de `source .venv/bin/activate` yerine `.venv\Scripts\Activate.ps1` çalıştır. Terminalin yazdığı [kişisel bağlantılar sayfasını](http://127.0.0.1:3000/connections?lang=tr) aynı bilgisayarda aç. Ctrl+C iki servisi de durdurur. Sonraki açılışlarda sanal ortamı etkinleştirip `promptc studio` çalıştırman yeterli. Web kodu güncellenirse yeniden derle.

## Yapay zekâ bağlantısı

[Yapay zekâ bağlantıları](docs/images/ai-connections.jpg) ekranının üstünde **Kişisel stüdyo** yazdığından emin ol. Genel sitede kişisel anahtar girişi kapalıdır.

- **ChatGPT üyeliği** için **ChatGPT ile devam et** seç. OpenAI hesabında giriş yapıp plan kullanımına izin ver. Kullanılabilir modelleri ve limitleri hesabın belirler. Uygulama ChatGPT sohbet geçmişini okuyamaz. Kullanımını **Kullanımı yönet** ile kontrol et.
- **API anahtarı** için 25 sağlayıcıdan birini seç. **Bu oturum** bölümünde anahtarı ve model kimliğini gir. **Bağlantı ekle** ile ekle. Anahtar yerel API’nin belleğinde kalır, bağlantıyı kaldırınca veya stüdyoyu kapatınca silinir. OpenAI API kullanımı ChatGPT üyeliğinden ayrı ücretlendirilir.
- **Yerel model** için Ollama veya LM Studio’yu başlat. Sağlayıcıyı seçip **Modelleri yükle** ile modeli ekle.
- **Özel sunucu** için uyumlu bir uç noktayı ve izin verilen modelleri sunucu ayarlarında tanımla. [Tüm sağlayıcılar ve ayarlar](docs/connections.md)

**Test gönder** bir model isteği yapar, ücret veya kota kullanımı doğurabilir. **Canlı modeller** metni seçtiğin modele gönderir. **Ajanlar** bölümünde ise kendi çalıştırdığın ajanın yanıtlarını kaydedersin. Uygulama Codex veya Claude Code’u senin yerine başlatmaz.

**Kredi harcamadan denemek için** Compiler ekranında **Yalnızca kurallar** anahtarını aç. Altında **Model çağrısı yok** yazdığını kontrol et ve **Promptu derle** düğmesine bas.

**Gizlilik ve maliyet.** Bu ayarda bile web derleyicisi metni Compiler API’sine gönderir. Hassas içerik için API’yi kendi bilgisayarında kullan. ChatGPT oturum bilgileri, sonraki girişler için kullanıcı dizininde ayrı bir dosyada saklanır. Paylaşılan sunucuda `OPENROUTER_API_KEY` varsa eski derleme akışı Agent Lab denemeleri kapalıyken de ücretli çağrı yapabilir. [Saklama, çıkış ve harcama sınırları](docs/connections.md)

## Daha fazlası

[Komut satırı](docs/cli.md) · [VS Code](integrations/vscode-extension/README.md) · [MCP](integrations/mcp-server/README.md) · [Tarayıcı eklentisi](extension/README.md) · [Araştırma ve ölçümler](docs/evaluations/agent-practices-2026-12-tr.md) · [Apache 2.0 lisansı](LICENSE)
