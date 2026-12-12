"""Compile a bounded authoring brief. A domain hint never grants permissions."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Literal

Language = Literal["en", "tr"]
Kind = Literal["agent", "skill"]


def compact(value: str, limit: int = 280) -> str:
    value = " ".join(value.split())
    if len(value) <= limit:
        return value
    return value[: limit - 1].rsplit(" ", 1)[0].rstrip(" .") + "…"


def fold(value: str) -> str:
    decomposed = unicodedata.normalize("NFKD", value.casefold().replace("ı", "i"))
    return "".join(c for c in decomposed if not unicodedata.combining(c))


def safe_name(value: str, fallback: str) -> str:
    slug = re.sub("[^a-z0-9]+", "-", fold(value)).strip("-")[:64].rstrip("-")
    if not slug or re.fullmatch(r"con|prn|aux|nul|com\d|lpt\d", slug):
        return fallback
    return slug


def language(text: str) -> Language:
    words = set(re.findall("[a-z]+", fold(text)))
    if re.search("[ğışİĞŞçÇ]", text) or words & {
        "icin",
        "kodu",
        "bir",
        "ajan",
        "olustur",
        "yap",
        "yaz",
        "ile",
        "veya",
        "dosya",
        "raporla",
        "degisiklikleri",
        "yazma",
        "kontrol",
        "incele",
        "duzenle",
        "testleri",
        "bul",
        "belirle",
        "listele",
        "hazirla",
        "ozetle",
        "belgesini",
    }:
        return "tr"
    return "en"


@dataclass(frozen=True)
class Practice:
    id: str
    # English and Turkish versions of a testable, domain-specific workflow.
    pattern: str
    inspect: tuple[str, str]
    deliver: tuple[str, str]
    exclude: tuple[str, str]
    near_miss: tuple[str, str]


PRACTICES = (
    Practice(
        "code-review",
        r"\b(?:code review|pull request|diff|review (?:the |a |this |my )?(?:code|patch|pr|changes?)|pr review|kod(?:u)? incele\w*|pr(?:['’ ]?[iyu]+)? (?:incele|gozden gecir)\w*|degisiklikleri incele\w*)\b",
        (
            "Compare changed lines with the previous behavior and one affected caller. Reproduce the failure or give a concrete counterexample.",
            "Değişen satırları önceki davranışla ve etkilenen bir çağrıyla karşılaştır. Hatayı yeniden üret veya somut bir karşı örnek ver.",
        ),
        (
            "For each finding give the file and line, impact, reproducing input and a regression check. State which changes were reviewed when there are no findings.",
            "Her bulgu için dosya ve satır, etki, hatayı gösteren girdi ve regresyon kontrolü ver. Bulgu yoksa hangi değişiklikleri incelediğini belirt.",
        ),
        ("release summaries or implementing a patch", "sürüm özeti hazırlama veya yama uygulama"),
        (
            "Summarize this pull request for release notes. Do not review its code.",
            "Bu PR için yalnızca sürüm özeti yaz. Kod incelemesi yapma.",
        ),
    ),
    Practice(
        "debug",
        r"\b(?:debug\w*|traceback|root cause|reproduc\w*|bug fix|fix (?:a |the )?bug|hata(?:yi|nin)?|kok neden\w*)\b",
        (
            "Reduce the failure to the smallest input, compare expected and observed behavior and isolate the first divergence.",
            "Hatayı en küçük girdiye indir, beklenen ve gözlenen davranışı karşılaştır ve ilk ayrışma noktasını bul.",
        ),
        (
            "Give reproduction steps, the supported cause, a minimal correction and a check that would have failed before it.",
            "Tekrar adımlarını, kanıtlanan nedeni, en küçük düzeltmeyi ve önceki sürümde başarısız olacak bir kontrolü ver.",
        ),
        ("rewriting error messages for style", "hata mesajını dil açısından düzenleme"),
        (
            "Rewrite this error message in plain English without investigating the cause.",
            "Nedenini araştırmadan bu hata mesajını sadeleştir.",
        ),
    ),
    Practice(
        "tests",
        r"\b(?:unit tests?|integration tests?|test cases?|test suite|regression tests?|coverage|pytest|(?:write|add|design|generate|create) (?:a |some )?tests?|test(?:leri|lerini|ler|i)? (?:ekle|yaz|uret)\w*|birim test\w*)\b",
        (
            "Locate the behavior contract and the existing test convention. Identify a normal case, a boundary and a failure path.",
            "Beklenen davranışı ve mevcut test biçimini bul. Normal kullanım, sınır durumu ve hata yolu seç.",
        ),
        (
            "Pair each input with an observable assertion and expected result. Report the check run and list unexecuted cases.",
            "Her girdi için gözlenebilir bir doğrulama ve beklenen sonuç ver. Çalışan kontrolü ve denenmeyen durumları listele.",
        ),
        (
            "explaining a test framework without a behavior to test",
            "test edilecek davranış olmadan bir test aracını açıklama",
        ),
        (
            "Explain how unit tests differ from integration tests. No test cases needed.",
            "Birim ve entegrasyon testi farkını açıkla. Test yazma.",
        ),
    ),
    Practice(
        "documentation",
        r"\b(?:readme|docs|documentation|runbook|changelog|release notes?|onboarding|dokuman\w*|belgele\w*|kurulum|surum not\w*)\b",
        (
            "Trace the documented path from a clean starting point. Verify commands and prerequisites against the supplied files.",
            "Belgedeki akışı temiz bir başlangıçtan izle. Komutları ve ön koşulları verilen dosyalarla doğrula.",
        ),
        (
            "Provide the exact section, steps in order, expected result and source for each command. Flag anything unverified.",
            "Bölümü, sıralı adımları, beklenen sonucu ve her komutun kaynağını ver. Doğrulanmayan adımları işaretle.",
        ),
        ("implementing the documented feature", "belgelenen özelliği kodlama"),
        (
            "Implement the feature described in the README without changing the docs.",
            "README içindeki özelliği uygula, belgeyi değiştirme.",
        ),
    ),
    Practice(
        "data-analysis",
        r"\b(?:csv|dataset|spreadsheet|data analysis|sql|metrics?|veri(?:ler\w*|yi|nin|si\w*|den|de)?|metrik\w*)\b",
        (
            "Identify the observation unit and time range. Inspect duplicates, nulls and exclusions before calculating results.",
            "Gözlem birimini ve tarih aralığını belirle. Hesaplamadan önce tekrarları, eksikleri ve dışlanan kayıtları kontrol et.",
        ),
        (
            "State the source, denominator, units and sample size. Reconcile one total independently and list limitations.",
            "Kaynağı, paydayı, birimi ve örnek sayısını belirt. Bir toplamı bağımsız doğrula ve sınırlamaları yaz.",
        ),
        ("changing a production dataset", "canlı veri kümesini değiştirme"),
        (
            "Rename these spreadsheet column headers. Do not analyze any values.",
            "Tablo sütunlarını yeniden adlandır, değerleri analiz etme.",
        ),
    ),
    Practice(
        "research",
        r"\b(?:research\w*|sources?|citations?|literature|arastir\w*|kaynak\w*)\b",
        (
            "Define the question and time window. Prefer primary sources, check dates and look for a conflicting observation.",
            "Soruyu ve tarih aralığını tanımla. Birincil kaynakları tercih et, tarihleri kontrol et ve karşı kanıt ara.",
        ),
        (
            "Connect each conclusion to a source and date. Separate reported facts, inference and missing evidence.",
            "Her sonucu bir kaynağa ve tarihe bağla. Belgelenenleri, çıkarımları ve kanıt eksiklerini ayır.",
        ),
        (
            "formatting a bibliography without verification",
            "doğrulama yapmadan kaynakça biçimlendirme",
        ),
        (
            "Alphabetize these research citations without checking the claims.",
            "İddiaları doğrulamadan araştırma kaynaklarını alfabetik sırala.",
        ),
    ),
    Practice(
        "implementation",
        r"\b(?:implement\w*|refactor\w*|develop\w*|build|function|component|code|kodla\w*|gelistir\w*|uygula\w*|bilesen\w*)\b",
        (
            "Trace the affected entry point, existing public contract and a representative caller. Identify the smallest change in scope.",
            "Etkilenen giriş noktasını, mevcut sözleşmeyi ve örnek bir çağrıyı izle. Kapsamdaki en küçük değişikliği belirle.",
        ),
        (
            "List changed or proposed paths, the behavior difference, one positive and one regression check, and remaining risks.",
            "Değişen veya önerilen yolları, davranış farkını, bir olumlu kontrolü, bir regresyon kontrolünü ve kalan riskleri listele.",
        ),
        ("unrelated refactoring or deployment", "ilgisiz düzenlemeler veya yayına alma"),
        (
            "Explain the word refactoring to a beginner. Do not change code.",
            "Yeni başlayan birine refaktör kavramını açıkla. Kodu değiştirme.",
        ),
    ),
)
GENERAL = Practice(
    "task",
    "",
    (
        "Identify the required output and extract the input facts and explicit constraints. Compare one valid and one invalid example.",
        "Beklenen çıktıyı belirle, girdideki olguları ve açık kısıtları çıkar. Bir uygun ve bir uygunsuz örneği karşılaştır.",
    ),
    (
        "Return the requested artifact, a check against each stated requirement and any unverified assumptions.",
        "İstenen çıktıyı, her açık koşul için bir kontrolü ve doğrulanmayan varsayımları ver.",
    ),
    (
        "requests to explain the instructions without performing the task",
        "yalnızca talimatların açıklanması",
    ),
    ("Explain the following task without doing it", "Aşağıdaki görevi yerine getirmeden açıkla"),
)


def choose_practice(text: str) -> tuple[Practice, list[str]]:
    """Prefer the requested action. Repeated keywords or appended notes do not increase a score."""
    lead = re.split(
        r"\n\s*\n|```|~~~|(?im:^\s*(?:>|context:|notes:|baglam:))", fold(text), maxsplit=1
    )[0]
    normalized = ""
    for sentence in re.split(r"(?<=[.!?])\s+", lead.replace("’", "'")):
        positive = []
        for clause in re.split(r"[,;\n]|\b(?:but|instead|ama|ancak)\b", sentence):
            # "X yerine Y" selects Y. "Do not X. Do Y." must not lose Y.
            clause = re.split(r"\byerine\b", clause)[-1]
            clause = re.split(
                r"\b(?:no|avoid|never|not|without|skip|don't|do not)\b", clause, maxsplit=1
            )[0]
            if re.search(
                r"\b(?:yapma|yazma|ekleme|istemiyorum|gerekmez|degistirme|inceleme|duzenleme|uretme|kullanma)(?:yin|yiniz)?[.!?]?\s*$",
                clause,
            ):
                continue
            if clause.strip(" .!?") not in {"", "do", "please", "please do", "lutfen"}:
                positive.append(clause)
        if positive:
            normalized = " ".join(positive)
            break
    matches = []
    for item in PRACTICES:
        if match := re.search(item.pattern, normalized):
            matches.append((match.start(), item, match.group()))
    if not matches:
        return GENERAL, []
    _, best, key = min(matches, key=lambda x: x[0])
    return best, [key]


@dataclass(frozen=True)
class Plan:
    kind: Kind
    task: str
    lang: Language
    practice: Practice
    signals: list[str]
    name: str
    trigger: str
    exclude: str
    acceptance: str
    edit: bool

    def tr(self, en: str, tr: str) -> str:
        return tr if self.lang == "tr" else en

    @property
    def description(self) -> str:
        return compact(
            self.tr(
                f"Handles requests such as “{self.trigger}”. Excludes {self.exclude}.",
                f"“{self.trigger}” gibi isteklerde devreye girer. Şu işleri kapsamaz — {self.exclude}.",
            ),
            512,
        )

    @property
    def artifact(self) -> str:
        return self.tr(*self.practice.deliver)

    @property
    def checks(self) -> list[str]:
        return list(
            dict.fromkeys(
                [
                    self.acceptance,
                    self.artifact,
                    self.tr(
                        "Every factual claim is supported by the supplied material or marked unverified.",
                        "Olgusal iddialar verilen içerikle desteklenmiş veya doğrulanmadığı belirtilmiş.",
                    ),
                    self.tr(
                        "No unapproved actions or out-of-scope changes.",
                        "Onaysız işlem veya kapsam dışı değişiklik yok.",
                    ),
                ]
            )
        )

    def probes(self) -> list[dict]:
        missed = self.tr(*self.practice.near_miss)
        subject = compact(self.task, 360)
        excluded = self.tr(*self.practice.exclude)
        if self.practice is GENERAL or self.exclude != excluded:
            missed = self.tr(
                f"Only do the following related work — {self.exclude}. Do not perform this task — {subject}",
                f"Yalnızca şu ilişkili işi yap — {self.exclude}. Şu görevi yerine getirme — {subject}",
            )
        return [
            {"query": subject, "activate": True},
            {
                "query": self.tr(
                    f"Based on the attached material, can you help with this request? {self.trigger}",
                    f"Ekteki içeriğe bakıp bu konuda yardımcı olur musun? {self.trigger}",
                ),
                "activate": True,
            },
            {"query": missed, "activate": False},
            {
                "query": self.tr(
                    f"Translate this request into Turkish without carrying it out — {subject}",
                    f"Bu isteği uygulamadan İngilizceye çevir — {subject}",
                ),
                "activate": False,
            },
        ]


def make_plan(
    kind: Kind,
    task: str,
    *,
    name: str = "",
    trigger: str = "",
    exclude: str = "",
    acceptance: str = "",
    edit: bool = False,
    lang: str = "auto",
    profile: str = "auto",
) -> Plan:
    task = task.strip()
    locale: Language = language(task) if lang == "auto" else ("tr" if lang == "tr" else "en")
    idx = int(locale == "tr")
    detected, signals = choose_practice(task)
    if profile != "auto":
        detected = next((d for d in (*PRACTICES, GENERAL) if d.id == profile), GENERAL)
        signals = []
    default_name = f"{detected.id}-{kind}"
    if not name:
        words = [
            w
            for w in re.findall(r"[a-z0-9]+", fold(task))
            if len(w) > 2
            and w
            not in {
                "task",
                "that",
                "the",
                "for",
                "and",
                "please",
                "you",
                "this",
                "skill",
                "agent",
                "bir",
                "icin",
                "ajan",
            }
        ]
        name = "-".join(words[:5])
    return Plan(
        kind,
        task,
        locale,
        detected,
        signals,
        safe_name(name, default_name),
        compact(trigger.strip() or re.split(r"(?<=[.!?])\s+|\n", task, maxsplit=1)[0], 220).rstrip(
            "."
        ),
        compact(exclude.strip() or detected.exclude[idx], 190).rstrip("."),
        compact(acceptance.strip() or detected.deliver[idx], 480),
        edit,
    )
