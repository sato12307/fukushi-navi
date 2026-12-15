# -*- coding: utf-8 -*-
"""都営住宅 定期募集の「申込地区別倍率表」PDFを1行ずつ厳密に読み、合計と公社の発表で確かめる（2026-12-15）。

scripts/toei-parse.py は建築年を軸に前後へ割る読み方で、どの回でも何かしら読めるが、
年度の範囲（平成10～15）・元年・区市町名の折り返し・列の入れ替わりで行を落とし、
どの回も PDF の合計と公社の発表に合わなかった（例：令和8年2月 単身者向 309戸 8,813人 ⇔ 発表 311戸 12,628人）。
こちらは行の形を決め打ちして読み、合わない行は「読めなかった行」として必ず出す。

使い方:
  python -I scripts/toei-parse-strict.py <倍率表PDFのフォルダ> <出力.json> [--oubo <応募状況PDFのフォルダ>] [--manual <手で読んだ発表.json>] [--merge data/toei-bairitsu.json]
  ・倍率表PDFのファイル名は「YYYY-MM_任意.pdf」（toei-parse.py と同じ。回は先頭の YYYY-MM）。
  ・応募状況PDF（「…抽せん結果について」）は1ページ目に今回、2ページ目に前回の区分ごとの戸数・人数がある。
    5月・11月の回は1ページ目の表が画像で文字が無い。その回は次の同じ月の回の2ページ目（前回）から取れる。
    取れないうちは --manual に {"2026-11": {"世帯向（一般募集住宅）": [戸, 人], ...}} を手で入れる（画像を見て読んだもの）。
  ・確かめること（回の全部の区分で全部そろったときだけ「合格」）:
    (1) 全行で 倍率＝申込者数÷募集戸数（小数1桁・四捨五入）
    (2) 行の戸数の合計＝表題の「N戸」＝合計の行の戸数、行の申込者数の合計＝合計の行の申込者数
    (3) 読めなかった行（区市町で始まる・倍率で終わるのに形に合わない行）が0、地区番号の重なりが0
    (4) 公社の発表の区分ごとの戸数・人数と一致（シルバーピアは単身者向＋二人世帯向の計）
  ・--merge を付けると、合格した回だけ data/toei-bairitsu.json のその回の行を置き換える（合格しない回は触らない）。
出力の行の形は toei-parse.py と同じ（era は範囲の最初の年・元年は1、人数の区分は全角数字にそろえる）。
"""
import sys, re, os, io, json, glob, unicodedata
from datetime import date

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")
from pypdf import PdfReader

ZEN = str.maketrans("０１２３４５６７８９ＳＬＤＫ･", "0123456789SLDK・")
HAN2ZEN = str.maketrans("0123456789~〜", "０１２３４５６７８９～～")

TOKYO = ("千代田区 中央区 港区 新宿区 文京区 台東区 墨田区 江東区 品川区 目黒区 大田区 世田谷区 渋谷区 中野区 杉並区 豊島区 北区 荒川区 "
         "板橋区 練馬区 足立区 葛飾区 江戸川区 八王子市 立川市 武蔵野市 三鷹市 青梅市 府中市 昭島市 調布市 町田市 小金井市 小平市 日野市 "
         "東村山市 国分寺市 国立市 福生市 狛江市 東大和市 清瀬市 東久留米市 武蔵村山市 多摩市 稲城市 羽村市 あきる野市 西東京市 瑞穂町 "
         "日の出町 檜原村 奥多摩町 大島町 利島村 新島村 神津島村 三宅村 御蔵島村 八丈町 青ヶ島村 小笠原村").split()
# PDFの文字の取り出しで、区市町名の最後の1字が別の場所へ飛んだ行がある（2024-08 車いす「武蔵村山 １人 856 村山 …」）。
# 4字以上の名前に限って、最後の1字が無い形も同じ区市町として受ける（3字以下は別の名前と紛れるので受けない）。
TRUNC = {c[:-1]: c for c in TOKYO if len(c) >= 4}
CITY = "(?:" + "|".join(sorted(list(TOKYO) + list(TRUNC), key=len, reverse=True)) + ")"
NINZU = r"(?:[0-9０-９](?:[～~〜][0-9０-９])?人(?:以上|～)?|単身)"
MAD = r"[0-9０-９][ＳＬＤＫSLDK]+(?:[・･][0-9０-９][ＳＬＤＫSLDK]+)*"
SQM = r"[0-9]+(?:\.[0-9]+)?(?:[～~〜][0-9]+(?:\.[0-9]+)?)?㎡?"
ERA = r"(?:昭和|平成|令和)[0-9元]+年?(?:[～~〜](?:(?:昭和|平成|令和)?[0-9０-９元]+年?))?"   # 「令和元～３」「平成25～令和４」は後ろが全角
ROW = re.compile(r"^(?P<city>" + CITY + r")(?:（[^）]{1,4}）)?\s+(?P<ninzu>" + NINZU + r")\s+(?P<chiku>[0-9]{1,5})\s+(?P<name>.+?)\s+(?P<koho>[0-9]+)\s+"
                 r"(?:(?P<madori>" + MAD + r")\s+(?P<sqm>" + SQM + r")|(?P<sqm2>" + SQM + r")\s+(?P<madori2>" + MAD + r"))\s+"
                 r"(?:(?P<ev>有|無)\s+)?(?P<era>" + ERA + r")\s+(?P<mo>[0-9,]+)(?:\s+(?P<mo2>[0-9,]+))?\s+(?P<bai>[0-9]+\.[0-9]|―)$")
TOTAL = re.compile(r"^(?:合計\s*)?(?P<koho>[0-9,]+)\s+(?P<mo>[0-9,]+)(?:\s+(?P<mo2>[0-9,]+))?\s+(?P<bai>[0-9]+\.[0-9])\s*(?:合計)?$")
CATS = ["単身者用車いす使用者向", "単身者向", "シルバーピア", "居室内で病死等があった住宅",
        "若年夫婦・子育て世帯向（定期使用住宅）", "世帯向（一般募集住宅）"]
# 公社の発表（応募状況）の区分名 → 倍率表の区分名
OUBO_CAT = {"単身者向": "単身者向", "単身者用車いす使用者向": "単身者用車いす使用者向", "シルバーピア": "シルバーピア",
            "居室内で病死等があった住宅": "居室内で病死等があった住宅", "世帯向": "世帯向（一般募集住宅）",
            "定期使用住宅若年夫婦・子育て世帯向": "若年夫婦・子育て世帯向（定期使用住宅）"}


def num(s):
    return int(s.replace(",", ""))


def lines_of(page_text):
    L = []
    for x in page_text.split("\n"):
        x = re.sub(r"[ 　]+", " ", x).strip()
        x = re.sub(r"(昭|平|令) (和|成)", r"\1\2", x)      # 「昭和60～平 成3」「平成30～令 和元」（年度の範囲の折り返し）
        x = re.sub(r"人 (以上|～)", r"人\1", x)              # 「2人 以上」
        x = re.sub(r"([ＳＬＤ]) (Ｋ)", r"\1\2", x)          # 間取りの折り返し「２ＬＤＫ・３Ｄ Ｋ」「２ＤＫ・２ＬＤ Ｋ」
        L.append(x)
    # 区市町の名前が折り返された行（「西東京市」＋「（田無） １人 549 …」・「武蔵村山」＋「市 １人 300 …」）を1行に戻す
    J, i = [], 0
    while i < len(L):
        x = L[i]
        if re.fullmatch(r"[一-龥ヶケ]{2,6}", x) and i + 1 < len(L):
            nx = L[i + 1]
            if nx.startswith("（"):
                J.append(x + " " + re.sub(r"^（[^）]*）\s*", "", nx)); i += 2; continue
            if re.match(r"^[区市町村] ", nx):
                J.append(x + nx); i += 2; continue
        J.append(x); i += 1
    return J


def parse_pdf(path, rnd):
    r = PdfReader(path)
    pages = [(pg.extract_text() or "") for pg in r.pages]
    head = re.sub(r"[ 　]+", " ", pages[0].strip().split("\n")[0]).strip()
    cat = next((c for c in CATS if head.startswith(c)), None)
    m = re.search(r"([0-9０-９,，]+)戸", head)
    head_koho = num(m.group(1).translate(ZEN).replace("，", ",")) if m else None
    rows, totals, odd = [], [], []
    for pg in pages:
        for line in lines_of(pg):
            if not line:
                continue
            mm = ROW.match(line)
            if mm:
                g = mm.groupdict()
                madori, sqm = (g["madori"], g["sqm"]) if g["madori"] else (g["madori2"], g["sqm2"])
                e0 = re.match(r"(昭和|平成|令和)([0-9元]+)", g["era"])
                sq = sqm.rstrip("㎡").replace("〜", "～").replace("~", "～").split("～")
                mo = num(g["mo"])
                if g["bai"] == "―":
                    if mo != 0:
                        odd.append(line); continue
                    bai = 0.0
                else:
                    bai = float(g["bai"])
                rows.append({"city": TRUNC.get(g["city"], g["city"]), "city_src": "head", "chiku": g["chiku"],
                             "ninzu": g["ninzu"].translate(HAN2ZEN), "name": re.sub(r"\s+", "", g["name"]),
                             "koho": int(g["koho"]), "era": e0.group(1) + ("1" if e0.group(2) == "元" else e0.group(2)),
                             "moushikomi": float(mo), "bairitsu": bai, "madori": madori.translate(ZEN),
                             "sqm_min": float(sq[0]), "sqm_max": float(sq[-1]), "ev": g["ev"] or "",
                             "round": rnd, "cat": cat, "city_trusted": True})
                continue
            mt = TOTAL.match(line)
            if mt:
                totals.append({"koho": num(mt.group("koho")), "mo": num(mt.group("mo")), "bai": float(mt.group("bai"))}); continue
            if re.search(r"([0-9]+\.[0-9]|―)$", line) or re.match(CITY + r"[\s（]", line) or re.search(ERA + r"\s+[0-9]", line):
                odd.append(line)
    sk = sum(x["koho"] for x in rows); sm = int(sum(x["moushikomi"] for x in rows))
    bad = [x for x in rows if abs(round(x["moushikomi"] / x["koho"] + 1e-9, 1) - x["bairitsu"]) > 0.051] if all(x["koho"] for x in rows) else rows
    seen, dup = set(), []
    for x in rows:
        if x["chiku"] in seen: dup.append(x["chiku"])
        seen.add(x["chiku"])
    why = []
    if not cat: why.append("区分が読めない")
    if bad: why.append("倍率が合わない行 %d" % len(bad))
    if odd: why.append("読めなかった行 %d" % len(odd))
    if dup: why.append("地区番号の重なり %d" % len(dup))
    if len(totals) != 1: why.append("合計の行が %d 本" % len(totals))
    elif (totals[0]["koho"], totals[0]["mo"]) != (sk, sm): why.append("合計の行 %d戸 %d人 ⇔ 行の和 %d戸 %d人" % (totals[0]["koho"], totals[0]["mo"], sk, sm))
    if head_koho != sk: why.append("表題 %s戸 ⇔ 行の和 %d戸" % (head_koho, sk))
    rep = {"file": os.path.basename(path), "round": rnd, "cat": cat, "rows": len(rows), "koho": sk, "mo": sm, "headKoho": head_koho,
           "totalLine": totals, "badBairitsu": [(x["name"], x["koho"], x["moushikomi"], x["bairitsu"]) for x in bad][:20],
           "odd": odd[:20], "dup": dup[:20], "ok": not why, "why": why}
    return rows, rep


def wareki_round(y, m):
    return "%04d-%02d" % (2018 + int(y), int(m))


def parse_oubo(path):
    """応募状況PDF → {回: {区分: (戸, 人)}}。文字の無いページ（画像の表）は何も返さない。"""
    out = {}
    for i, pg in enumerate(PdfReader(path).pages):
        t = unicodedata.normalize("NFKC", pg.extract_text() or "")
        t = re.sub(r"\s+", "", t)
        m = re.search(r"前回\(令和(\d+)年(\d+)月\)", t) if i > 0 else re.search(r"令和(\d+)年(\d+)月都営住宅入居者募集にかかる", t)
        if not m:
            continue
        rnd = wareki_round(m.group(1), m.group(2))
        for sec in re.split(r"\(\d\)(?=[^\d(])", t)[1:]:
            name = sec.split("(小数点")[0]
            cat = OUBO_CAT.get(name)
            if not cat:
                continue
            mk = re.search(r"計(\d[\d,]*)戸(\d[\d,]*)名", sec) or re.search(r"戸(\d[\d,]*)名(\d[\d,]*)倍", sec)
            if mk:
                out.setdefault(rnd, {})[cat] = (num(mk.group(1)), num(mk.group(2)))
    return out


def src_url(name):
    """「YYYY-MM_000059601.pdf」→ 公社のPDFのURL（その形でない名前はそのまま）"""
    m = re.fullmatch(r"\d{4}-\d{2}_(\d{9})\.pdf", name)
    return "https://www.to-kousya.or.jp/content/%s.pdf" % m.group(1) if m else name


def main():
    a = sys.argv[1:]
    opt = {}
    for k in ("--oubo", "--manual", "--merge"):
        if k in a:
            i = a.index(k); opt[k] = a[i + 1]; del a[i:i + 2]
    pdfdir, dst = a[0], a[1]
    files = sorted(glob.glob(os.path.join(pdfdir, "*.pdf")))
    rows_by, reps = {}, []
    for f in files:
        rnd = os.path.basename(f).split("_")[0]
        rows, rep = parse_pdf(f, rnd)
        reps.append(rep); rows_by.setdefault(rnd, []).extend(rows)
    # 公社の発表
    oubo, src = {}, {}
    conflicts = []
    if "--oubo" in opt:
        for f in sorted(glob.glob(os.path.join(opt["--oubo"], "*.pdf"))):
            for rnd, d in parse_oubo(f).items():
                for cat, v in d.items():
                    if cat in oubo.get(rnd, {}) and oubo[rnd][cat] != v:
                        conflicts.append((rnd, cat, oubo[rnd][cat], v, os.path.basename(f)))
                    oubo.setdefault(rnd, {})[cat] = v
                    src.setdefault(rnd, set()).add(os.path.basename(f))
    if "--manual" in opt:
        for rnd, d in json.load(open(opt["--manual"], encoding="utf-8")).items():
            for cat, v in d.items():
                v = tuple(v)
                if cat in oubo.get(rnd, {}) and oubo[rnd][cat] != v:
                    conflicts.append((rnd, cat, oubo[rnd][cat], v, "manual"))
                oubo.setdefault(rnd, {})[cat] = v
                src.setdefault(rnd, set()).add("manual")
    verdict = {}
    for rnd in sorted(rows_by):
        rr = [x for x in reps if x["round"] == rnd]
        why = []
        for x in rr:
            if not x["ok"]:
                why.append("%s: %s" % (x["cat"] or x["file"], "・".join(x["why"])))
        ann = oubo.get(rnd)
        if not ann:
            why.append("公社の発表が無い")
        else:
            got = {x["cat"]: (x["koho"], x["mo"]) for x in rr}
            if set(got) != set(ann):
                why.append("区分が発表と違う 倍率表%s ⇔ 発表%s" % (sorted(got), sorted(ann)))
            for cat in sorted(set(got) & set(ann)):
                if got[cat] != ann[cat]:
                    why.append("%s: 行の和 %d戸 %d人 ⇔ 発表 %d戸 %d人" % (cat, got[cat][0], got[cat][1], ann[cat][0], ann[cat][1]))
        for c in conflicts:
            if c[0] == rnd:
                why.append("発表どうしが食い違う %s %s ⇔ %s（%s）" % c[1:])
        verdict[rnd] = {"ok": not why, "why": why, "rows": len(rows_by[rnd]),
                        "classes": {x["cat"]: [x["koho"], x["mo"]] for x in rr}, "oubo": {k: list(v) for k, v in (ann or {}).items()},
                        "ouboFrom": sorted(src.get(rnd, [])), "files": [x["file"] for x in rr]}
    for x in reps:
        print(json.dumps({k: x[k] for k in ("file", "round", "cat", "rows", "koho", "mo", "headKoho", "ok", "why")}, ensure_ascii=False))
    print("")
    for rnd, v in verdict.items():
        print(rnd, "合格" if v["ok"] else "不合格", v["rows"], "行", "" if v["ok"] else " / ".join(v["why"]))
    good = [r for r in rows_by if verdict[r]["ok"]]
    json.dump({"verdict": verdict, "report": reps, "rows": [x for r in sorted(good) for x in rows_by[r]]},
              open(dst, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    if "--merge" in opt and good:
        p = opt["--merge"]
        d = json.load(open(p, encoding="utf-8"))
        for rnd in sorted(good):
            idx = [i for i, x in enumerate(d["rows"]) if x["round"] == rnd]
            at = idx[0] if idx else len(d["rows"])
            keep = [x for x in d["rows"] if x["round"] != rnd]
            at = sum(1 for i, x in enumerate(d["rows"]) if i < at and x["round"] != rnd)
            d["rows"] = keep[:at] + rows_by[rnd] + keep[at:]
            v = verdict[rnd]
            d.setdefault("added", [])
            d["added"] = [x for x in d["added"] if x.get("round") != rnd]
            d["added"].append({"round": rnd, "at": date.today().isoformat(),
                               "how": "scripts/toei-parse-strict.py で1行ずつ厳密に読んだ。全区分で、全行の倍率＝申込者数÷募集戸数、"
                                      "PDFの表題・合計の行と公社の発表（応募状況）の区分ごとの戸数・人数に一致（"
                                      + "・".join("%s%s戸%s人" % (c, format(k, ","), format(m, ",")) for c, (k, m) in v["classes"].items()) + "）。",
                               "files": [src_url(x) for x in v["files"]], "totals": [src_url(x) for x in v["ouboFrom"]]})
            print("置き換え", rnd, len(idx), "行 →", len(rows_by[rnd]), "行")
        d["added"].sort(key=lambda x: x["round"])
        d["updated"] = date.today().isoformat()
        json.dump(d, open(p, "w", encoding="utf-8"), ensure_ascii=False)


if __name__ == "__main__":
    main()
