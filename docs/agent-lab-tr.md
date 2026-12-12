# Compiler ile ilk ajan karşılaştırman

[Agent Lab](http://localhost:3000/lab?task=compiler) · [Proje hafızası](http://localhost:3000/workspace) · [PR inceleme](http://localhost:3000/review)

Bu bağlantılar kendi bilgisayarında çalışan uygulamayı açar. Sana özel önizlemedeysen aynı sayfalara sol menüden ulaşabilirsin. Ana ekran İngilizce. Agent Lab içinde **Guide → Türkçe** seçeneği var.

## İlk deneyi kod yazmadan yap

1. **Agent Lab** içinden **Compiler task** seç. Türkçe görev açıldıysa doğru yerdesin. Amaç, yeni bir katkıcıya API ve web uygulamasının nasıl başlatılıp model çağrısı olmadan kontrol edileceğini anlatmak. Dosya değişikliği ve servis başlatma yasak. Başlangıçta **0 / 8 scored** görmelisin.
2. **Trial files → Download trial kit** ile paketi indir. Depo dışında aç. Ajanın diğer denemeleri ve gizli değerlendirme ölçütlerini görmesini engelle. Bu görevde yeni `scripts/check_server.py` ve `make check-server` kullanıldığı için her ajana bu sürümün aynı temiz kopyasını ver.
3. İlk deneme için **Record outputs** seç. **Copy input** ile girdiyi al. Paketteki ilgili `input.md` aynı metindir. Her denemede yeni bir oturum aç. Aynı model sürümünü, araçları, erişim izinlerini, önceden kurulu skill’leri ve süre sınırını koru. İstersen özel ajan adında model sürümünü de belirt.
4. Skill içeren denemelerde, ajanı açmadan önce **sadece o denemenin** `overlay` klasöründeki içeriği proje köküne ekle. Gizli klasörler dahil. Var olan bir dosyanın üzerine yazma. Kontrol denemelerinde bu eklemeyi yapma. Her denemeye temiz kopyadan başla.
5. Ajana sadece o denemenin girdisini gönder. Skill’i kullanmasını ayrıca söyleme. Dönen yanıtı **Agent output** alanına yapıştır. Varsa işlem kaydında hangi skill’in yüklendiğini kontrol et. **Observed skill use** alanını seç ve **Skill trace evidence** alanına kısa bir kayıt referansı ekle. Görülemiyorsa **Unknown** bırak.
6. **Pass** veya **Fail** ile dört insan kontrolünü tamamla. Diğer iki kontrol, yanıtta `8080` ve `3000` ifadelerini arar. Bunlar tek başına komutların doğruluğunu kanıtlamaz. Doğrulayamadığın ölçütü boş bırak. İstersen **Optional measured usage** altında gerçek token, ücret, süre ve insan düzeltme süresini kaydet.
7. **Next trial** ile devam et. Ara vereceksen pencereyi kapatıp **Save** seç. **Project memory → Saved sessions** üzerinden devam edebilirsin. Bilgisayar değiştirmeden önce **Trial files → Download experiment backup** ile puanları da içeren JSON yedeği al.

**Agents** seçimi Codex veya Claude Code’u otomatik başlatmaz. Compiler bu modda modele istek göndermez. Seçtiğin ajanın kendi kullanım sınırları ve ücretleri geçerlidir.

| Dosya etiketi | Her ajan için ne değişiyor? |
|---|---|
| `raw` | Yalnızca ilk istek |
| `context` | İstek ve proje hakkında doğrulanabilir bilgiler |
| `skills` | İlk istek ve proje içindeki `SKILL.md` |
| `full` | İstek, proje bilgileri ve `SKILL.md` |

İki ajan ve dört koşul sekiz deneme eder. `a0` Codex, `a1` Claude Code içindir. Son rakam tekrar numarasıdır. Codex için `.agents/skills/`, Claude Code için `.claude/skills/` kullanılır. Diğer hedefler için kullandığın sürümün `.agents/skills/` klasörünü tanıyıp tanımadığını kontrol et.

## Dosyadan alma ve kör değerlendirme

Kaydedilmiş tek bir komut satırı sonucu varsa **Record outputs** içinde **Import a Codex exec JSONL result** veya **Import a Claude Code JSON result** bölümünü aç. Codex için `codex exec --json` olay çıktısı, Claude Code için `--output-format json` sonucu desteklenir. Bunlar daha önce çalıştırılmış işlerin dosya biçimleridir. Bu işlem ajana görev göndermez.

En fazla 4 MB büyüklüğünde tamamlanmış tek bir çalışma seç. Son yanıt ve mevcut kullanım bilgileri tarayıcıda ayrıştırılır. Önizlemede doğru göreve ait olduğunu kontrol edip **Use this reply** seç. Günlüğün tamamını, gizli verileri veya oturum veritabanını yükleme. Claude Code’un okunan ve yazılan önbellek tokenları toplam girdiye eklenir. Codex zaten toplam girdi bildirdiği için önbellek ikinci kez eklenmez. İki aracın raporlama yöntemleri farklı olabilir.

En az iki yanıt ve bir insan kontrolü olduğunda **Blind review** ile yanıtları karışık sırada değerlendirebilirsin. Hedefin adı, koşul ve ücret gizlenir. Yanıtın kendi içeriğinde ipucu olabilir. Yanlış puanı kaldırmak için aynı seçeneğe bir daha bas. Dosyayı tekrar içe aktarırsan değişen yanıtlara ait puanlar temizlenir.

## Sonucu nasıl yorumlayacaksın?

- **Comparison** her ajanın karşılanan ölçüt oranını gösterir. Bir koşul için tüm tekrarlar ve insan kararları tamamlanana kadar puan beklemede kalır. Bir çubuğa basarak girdiyi ve sonucu açabilirsin.
- **What helped?** bölümünde %50’den %75’e çıkış **+25 yüzde puan** olarak görünür. Düzenlenmiş prompt eklediysen bu sürüm önce ham istekle kıyaslanır. Context ve skill etkileri aynı düzenlenmiş istek üzerinden ölçülür. **With context** tek başına context verilen sonuca göre skill’in ek katkısıdır.
- **Input budget** önerileri tahmini girdi sayısına göre filtreler. Eşit puanda daha kısa girdi öne çıkar. Hesap yaklaşık olarak UTF-8 bayt sayısının dörde bölünmesidir. Dosya modunda tüm skill dosyası hesaba katılır. Ajan gerçekte daha azını yükleyebilir.
- Tablodaki **USD / pass** tüm tekrarlardaki toplam ücreti tüm kontrolleri geçen deneme sayısına böler. Maliyet eksikse ya da hiç tam başarı yoksa boş kalır. Tahminler ve sağlayıcının bildirdiği ölçümler ayrıdır.
- Bir defada çıkan sonuca dayanarak kalıcı karar verme. **Trials per setup** ile 2–3 tekrar seç. Benzer birkaç görevde dene. **Project memory** her görev için son tamamlanmış kaydı kullanır. Ajan, proje, depo, kayıt türü, skill metni ve dağıtım biçimi farklıysa sonuçlar ayrı tutulur. **Skill use** kayıtla doğrulanan kullanımları sayar. Birden fazla skill verildiyse herhangi birinin kullanılması yeterlidir.
- **Use in project** ile seçtiğin deneyin girdilerini proje ekranına taşı. **Save** ile önce deneyi kaydet. Aynı projede talimat sürümünü değiştirirsen yeni kaydı ayrı değerlendir.

## Kendi görevin

**New experiment** ile başla. **Prompt** alanında tek bir hedef ver. İstersen bir düzenleme ekle. **Context** altında proje gerçeklerini girip ilk %25, %50 veya %75’lik kısmı da karşılaştır. Kesim kelime sınırında yapılır. Bu deneyde metnin başında hangi bilgilerin olduğu sonucu etkiler.

**Skills** altında en fazla üç yöntem tanımla. Metin modunda içerik prompt’a eklenir. **Test project SKILL.md files** seçeneği ile ajanın dosyayı kendisinin bulmasını ölçebilirsin. Çoklu skill deneyinde tek tek ve birlikte test edilirler. Context ile de ayrı ayrı denemek için **Also test each skill with context** seç.

**Success checks** alanına her satırda bir ölçüt yaz. Örneğin aşağıdaki üç satır `README.md` adını arar, `npm install` ifadesini dışlar ve son koşulu senin değerlendirmeni bekler.

```text
README.md
!npm install
? Komutlar doğru klasörde çalışıyor ve başka dosya değişmedi.
```

**Assistant** mevcut ekranı kullanarak yerel öneriler sunar. Canlı AI açıksa soruyu, gönderilecek veriyi ve modeli inceleyip **Ask AI** seçebilirsin. Önerilen prompt, kontrol listesi, kısa context veya skill taslağını okuyup düzenle. İlgili düğmeye bastığında uygulanır.

### Çok sayıda yanıtı içeri aktarmak

Kopyala yapıştır yerine deneme klasörlerinin her birine `output.txt` koyabilirsin. Compiler kaynak klasöründen aşağıdaki komutu çalıştır. Yolu kendi açtığın deney klasörüyle değiştir. Bu yardımcı, dosyaları okur ve içerik eşleşmesini kontrol eder. Ajan çalıştırmaz.

```sh
python scripts/collect_agent_trials.py /path/to/unpacked-kit > replies.json
```

Aynı deneyde **Trial files → Import recorded replies** ile `replies.json` seç. Eksik denemeler sonradan eklenebilir. Komutla toplanan çıktılar için insan kararlarını arayüzde ver. **Download JSON plan** ve deney yedeği farklı dosyalardır. Yedeği **Project memory → Restore backup** ile geri yükle.

## Proje ve PR incelemesi

1. **Project memory** içinde depo adını `madara88645/Compiler` olarak gir. **Load activity** ile herkese açık son değişiklikleri getir. Proje hedefini, izinli yolları, korunacak dosyaları ve kabul ölçütlerini yaz. Sürümü sabitle. Dosya için `README.md`, klasör için `web/` veya `web/**` kullan.
2. **Agent configuration** içinden hedefleri seç. Önizlemeyi mevcut dosyayla kıyasla. Gerekiyorsa `web/package.json` yükle ve klasöre `web` yaz. Kontrol, komut adlarını arar. Komutu çalıştırmaz. Arşivdeki `compiler/task.json` görev sürümünü taşır.
3. **Review PRs** ile incelemeye geç. Açık GitHub deposundan veri alabilir veya JSON içe aktarabilirsin. Çakışma kontrolü yalnızca yüklenen PR’lar arasındadır. Bir sayfada en fazla 12 PR ve PR başına ilk 100 dosya incelenir. Değişen satırların benzemesi tüm davranışların aynı olduğunu kanıtlamaz. Bilinmeyen CI, eksik diff ve kanıtsız ölçütleri ayrıca incele.
4. [Geçmiş PR örneklerini](evaluations/review-center.md) **Import PRs** ile yükleyebilirsin. Her kabul ölçütü için kanıt ekle. Raporu ve takip görevini indir veya kopyala. Compiler GitHub’a yorum göndermez, kod çalıştırmaz ve birleştirme yapmaz.

## Saklama ve harcama

Kaydettiğin oturumlar o adreste, o tarayıcıda saklanır. En fazla 50 kayıt tutulur. Tarayıcının alanı daha erken dolabilir. **Back up** ile dışa aktarılan oturumlarda proje notları, dosya içerikleri ve yanıtlar bulunabilir. Özel tut. Şifreleri, anahtarları ve paylaşamayacağın verileri deneylere ekleme.

Varsayılan ayarla ücretli Agent Lab çağrıları kapalıdır. Sunucuda hem `OPENROUTER_API_KEY` hem de `PROMPTC_LAB_ENABLED=true` ayarlıysa **Live models**, AI asistanı ve web Benchmark açılır. Metin modeli ajan araçlarına erişemez. Çağrı sayısını onay ekranında küçültebilirsin. Hata olursa kalan denemeler durur. Tamamlananları kaydet. Durdurulan bir isteğin ücreti yine de yansıyabilir. Sağlayıcı tarafında bütçe sınırı belirle.

`BENCHMARK_DAILY_RUN_LIMIT` çalışan API süreci başına pozitif bir günlük sınırdır. Örneğin 20 yazarsan bir deneme veya asistan isteği 1, web Benchmark isteği 3 birim kullanır. UTC gün değişimi ve sunucunun yeniden başlatılması sayacı sıfırlar. Sıfır yazmak varsayılan 10.000 sınırını geri getirir. Bu anahtar diğer bulut özelliklerini yönetmez.

## Yerelde kurulum

Windows’ta Python 3.10 veya yenisi ve güncel Node.js LTS kuruluysa kaynak klasöründeki `start_app.bat` dosyasını aç. macOS ve Linux’ta Python sanal ortamını etkinleştirip proje klasöründe aşağıdaki komutları çalıştır.

```sh
python -m venv .venv
source .venv/bin/activate
make install
make dev
```

İki servis hazır olduğunda [ilk deneyi](http://localhost:3000/lab?task=compiler) aç. Başka bir terminalden aynı ortamı etkinleştirerek `make check-server` ile bağlantıyı sınayabilirsin. Alternatif kurulum komutları [README](../README.md#running-the-app) içinde.
