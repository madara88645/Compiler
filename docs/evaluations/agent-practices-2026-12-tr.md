# Ajan, skill ve bağlam tasarımında hangi kararları aldık?

12 Aralık 2026 · [English](agent-practices-2026-12.md) · [Kullanım rehberi](../agent-lab-tr.md) · [64 ilk istek](authoring-cases.tsv) · [32 ek istek](authoring-challenges.tsv) · [48 ayrı kontrol](authoring-holdout.tsv) · [Yerel tekrar komutu](../../scripts/evaluate_authoring.py)

## Hangi bilgiyi nereye koymalı?

| İhtiyaç | Başlangıç seçimi | Ne zaman değiştirilmeli? |
| --- | --- | --- |
| Tek görev ve o göreve ait sınırlar | Prompt, doğrulanacak sonuç ve izin verilen dosyalar | Aynı talimat birkaç işte yeniden kullanılıyorsa ortak kısmı ayır. |
| Bir projeye ait değişmeyen kurallar | Ajanın desteklediği proje talimatı, örneğin `AGENTS.md` | Alt dizine özgü kuralı o dizine taşı. Üst ve alt kurallarda çelişkiyi kontrol et. |
| Sadece bu işte gerekli bilgi | Kaynak, tarih ve ilgili kısa bölümden oluşan context | Yeni bölüm, somut bir eksikliği gideriyorsa ekle. Kalan kısmı gerektiğinde erişilebilir bırak. |
| Tekrar eden prosedür | Açık tetikleyici, yakın bir istisna, işlem ve doğrulama içeren `SKILL.md` | Ajan kendiliğinden kullanmıyorsa önce açıklamasını, kullanıyor ama yanılıyorsa adımları incele. |
| Ayrı bir karar veya bağımsız inceleme | Dar sorumluluk alanı olan bir ajan profili | İkinci ajan için önce kendi başına doğrulayabileceği kanıtı, kimin yazabileceğini ve devir sonunu tanımla. |

Bu tablo bir başlangıç önerisidir. Her ajan için geçerli bir token miktarı ya da ideal skill sayısı bilinmiyor. Compiler, seçtiğin ölçütlerde ve o görevde denenen seçenekler arasından öneri verir.

## Güncel belgelerin uygulamadaki karşılığı

### Ajanlar ve izinler

- [OpenAI subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents) ve [AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md) ayrımına göre özel rolü `.codex/agents/<ad>.toml` dosyasına yazıyoruz. Alanlar `name`, `description` ve `developer_instructions`. Ebeveyn oturumunun izinleri, sandbox ve onay kuralları geçerlidir. Dosya bunları genişletmez.
- [Claude Code alt ajanları](https://code.claude.com/docs/en/sub-agents) için `.claude/agents/<ad>.md` üretiyoruz. Varsayılan araçlar `Read, Grep, Glob`. Açık yazma tercihi, işi üstlenen ajana `Edit, Write` ekliyor. İncelemecinin listesi değişmiyor.
- [GitHub Copilot özel ajan yapılandırması](https://docs.github.com/en/copilot/reference/custom-agents-configuration) için `.github/agents/<ad>.agent.md` kullanıyoruz. Araçlar `read` ve `search`, isteğe bağlı olarak da `edit`. İstemciye ve kuruluş ayarlarına göre destek değişebilir.
- [Anthropic'in ajan tasarım örnekleri](https://www.anthropic.com/research/building-effective-agents) doğrultusunda önce tek rol kullanıyoruz. İkinci rolü açarsan bir kez kanıtı kontrol eder ve sonucu işi üstlenen ajana döndürür. Bu, Compiler’ın varsayılan iş bölümüdür. Üretilen dosyanın kendisi bir ajanı başlatmaz.
- [OpenAI Agents API](https://developers.openai.com/api/docs/guides/agents-api/overview) gibi çalıştırma ortamları ek araç ve oturum yönetimi sağlar. Buradaki **Live models** yalnızca metin isteğidir. CLI ile yapılan bir çalıştırma gibi değerlendirilmez.

### Skill seçimi ve bağlam

- [Agent Skills biçimi](https://agentskills.io/specification), [OpenAI Skills](https://learn.chatgpt.com/docs/build-skills), [Claude Code Skills](https://code.claude.com/docs/en/skills) ve [Anthropic yazım rehberi](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) üzerinden hazırladık. Dizin ile `name` aynı olmalı. Taşınabilirlik için küçük Latin harfleri, rakamlar, tekil tireler ve en fazla 64 karakter kullanıyoruz. Açıklama ne zaman kullanılacağını ve yakın bir istisnayı içerir. Standart en fazla 1.024 karakter kabul ediyor. Yerel üretici bunu 512 ile sınırlar. 500 satır eşiği bir düzenleme önerisidir.
- [Açıklama optimizasyonu](https://agentskills.io/skill-creation/optimizing-descriptions) ile [skill değerlendirmesi](https://agentskills.io/skill-creation/evaluating-skills) iki ölçümü ayırıyor. **Activation tests** bölümünde iki olumlu ve iki benzer olumsuz istek için her hedefte üçer denemeye kadar kullanım kaydı tutulabilir. İstenen durumda tetiklenme ve gereksiz tetiklenme paydaları ayrıdır. Başlangıç örneklerini kendi işlerinden toplam 20 vakaya kadar genişletebilirsin. Üç hedefin sonuçları aynı rapora girer. Geri yüklemede dosya yolları ve içerikleri karşılaştırılır. Yeni kararlar varsa önce onları kaydet. İş akışını ayarlarken kullanılmayan örnekleri son kontrol için ayrı tut.
- [Bağlam mühendisliği](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) gereksiz içeriğin maliyetini ve doğru zamanda bilgi yüklemeyi vurguluyor. Agent Lab’de %25, %50, %75 ve tamamı ilk metindeki sıraya göre denenir. Kelime bölünmez, tekrar eden parçalar elenir. Bu yüzdeler yaklaşık metin uzunluğudur. Önemli bilgi sonda olabilir. Aynı ölçümü farklı sıralamayla tekrarla.

### Karşılaştırma ve bütçe

- [OpenAI değerlendirme rehberi](https://developers.openai.com/api/docs/guides/evaluation-best-practices) değerlendirmede sıra ve uzunluk yanlılığına dikkat çekiyor. Benchmark yanıtların yerini rastgele belirler, adları gizler ve sonuçları özgün sıraya geri taşır. İsteğe bağlı referansı yalnızca değerlendiren model alır. Uzun yanıtta modelin gördüğü baş ve son bölüm açıklanır. **Check both answer orders** aynı iki yanıtı ters sırayla bir kez daha puanlatır. İki geçerli değerlendirmede ölçüt puanları ortalanır. Tercih değişirse **Order sensitive**, değerlendirme eksikse **Review required** gösterilir. İki karar da aynı modelden geldiği için bu yöntem bağımsız doğrulama sağlamaz. Kritik kararlarda insan incelemesi gerekir.
- [Ajan değerlendirmesi](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) sonucu, ara faaliyetlerden ayrı tutmayı önerir. Kullanımı ancak iz kaydı varsa sayıyoruz. Kaydı olmayan deneme belirsiz kalır. Kod değişikliğini doğrulamak için çalışan test, ortaya çıkan dosya ya da inceleme kanıtı gerekir. Metin eşleşmesi tek başına yeterli değildir.
- [OpenAI prompt önbelleği](https://developers.openai.com/api/docs/guides/prompt-caching) tam eşleşen başlangıca dayanır. Token Optimizer iki yazının ortak başlangıcını gösterir. Araç tanımları, mesaj yapısı ve sağlayıcı politikası da etkili olduğundan bu bir önbellek isabeti veya indirim garantisi değildir. Fiyatların kaynağı [OpenRouter model kataloğu](https://openrouter.ai/api/v1/models), son kontrol 12 Aralık 2026. Model seçimi isteğe özeldir.

## İş akışı önerisini nasıl ölçtük?

Her isteğe kuralları çalıştırmadan önce tek bir hedef iş akışı ve dil etiketi verdik. Yedi uzmanlık ve bir genel görev var. İlk 64 örnek ve daha dolaylı ifadeler içeren 32 ek örnek geliştirme sırasında kullanıldı. Eylemle çıktıyı birlikte arayacak şekilde kuralları değiştirdikten sonra aynı örnekleri yeniden çalıştırdık.

**Ayrı kontrol grubu** için kuralları `7dfdff1` sürümünde sabitledik. Ardından her iş akışı için üç Türkçe ve üç İngilizce yeni görev yazdık. İlk sürümü aynı etiketlerle yeniden çalıştırdık. Bu 48 örneği kuralları değiştirmek için kullanmadık.

| Ölçüm | İş akışı | Dil |
| --- | ---: | ---: |
| İlk 64 örnekte ilk sürüm, `f8124e9` | 53/64 | 63/64 |
| 32 ek örnekte ikinci düzenleme öncesi | 14/32 | 32/32 |
| Geliştirme setinde güncel kurallar | 96/96 | 96/96 |
| Ayrı kontrol grubunda ilk sürüm, `f8124e9` | 18/48 | 48/48 |
| Ayrı kontrol grubunda güncel kurallar, `7dfdff1` | 31/48 | 48/48 |

Son satırda 24 Türkçe isteğin 14’ü, 24 İngilizce isteğin 17’si doğru iş akışına gitti. Kaçan 17 isteğin 13’ü genel göreve düştü. Dört istekte farklı bir uzmanlık seçildi. Örneğin ilk cümle yalnızca sorunu tarif ediyorsa ikinci cümledeki asıl istek gözden kaçabiliyor. Özellikle kısa ve dolaylı ifadelerde **Preview workflow** ile seçimi gör. Gerekirse **Workflow** ve **Language** ile açıkça belirle. Profil seçimi izinleri değiştirmez.

```sh
python scripts/evaluate_authoring.py
python scripts/evaluate_authoring.py --holdout
python -m pytest -q tests/test_authoring.py tests/test_optimization_guards.py tests/test_blind_benchmark.py
```

Bunlar elle hazırlanmış küçük örnekler. Etiketleri ikinci bir değerlendirici doğrulamadı. Kullanıcı trafiği, gerçek bir ajan çalışması, skill tetiklenmesi veya çıktı kalitesi ölçülmedi. Yayımlanan bu örnekler sonraki iyileştirmelerde kullanılırsa yeni bir kontrol kümesi ayır. Model fiyatları, erişim ve istemci davranışı zaman içinde değişebilir.
