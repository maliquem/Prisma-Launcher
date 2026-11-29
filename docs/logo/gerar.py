# Gera as propostas de logo do Prisma Launcher (SVG) e a prévia. Rodar: python docs/logo/gerar.py
# Mesma família do logo do Prisma (K:\src\Prisma\docs\logo\gerar.py): letras desenhadas à mão em traços na grade
# de altura 100, símbolo facetado em três tons na grade 64 (4 = 1 px a 16 px). Aqui os tons são o laranja
# --primary de src/ui/tokens.css, e a placa é o --bg, como em src-tauri/icons/prisma-mark.svg.
from pathlib import Path

OUT = Path(__file__).parent

DARK = dict(ink="#e6eaf0", sub="#aeb8c5", hi="#ffa274", acc="#ff5a1f", lo="#b33b0c")
LIGHT = dict(ink="#0f1720", sub="#3d4856", hi="#ff8a50", acc="#e94b12", lo="#9a300a")
TILE = "#0c131b"

S = 14  # espessura do traço das letras (igual ao Prisma)
P_ = "M7,108 V7 H34 A25.5 25.5 0 0 1 34,58 H7"
GLYPH = {  # avanço, traços; cortados na faixa 0..100 pelo clipPath
    "P": (67, [P_]),
    "R": (67, [P_, "M30,58 L64,108"]),
    "I": (14, ["M7,0 V100"]),
    "S": (64, ["M64,7 H28.5 A21.5 21.5 0 0 0 28.5,50 H35.5 A21.5 21.5 0 0 1 35.5,93 H0"]),
    "M": (86, ["M7,108 V0 L43,72 L79,0 V108"]),
    "A": (76, ["M-2,112 L38,4 L78,112"]),  # Λ, eco do prisma
    "L": (60, ["M7,0 V93 H60"]),
    "U": (72, ["M7,0 V64 A29 29 0 0 0 65,64 V0"]),
    "N": (72, ["M7,108 V0 L65,100 V-8"]),
    "C": (70, ["M70,7 H50 A43 43 0 0 0 50,93 H70"]),
    "H": (72, ["M7,0 V100", "M65,0 V100", "M7,50 H65"]),
    "E": (60, ["M60,7 H7 V93 H60", "M7,50 H54"]),
}
KERN = {"R": -3, "I": -3, "S": 2, "M": 2}  # espaçamento ótico depois da letra


def word(text, gap):
    x, out = 0, []
    for ch in text:
        adv, paths = GLYPH[ch]
        out += [f'<path transform="translate({x} 0)" d="{d}"/>' for d in paths]
        x += adv + gap + KERN.get(ch, 0)
    return x - gap - KERN.get(text[-1], 0), "".join(out)


def sym_cubo(c):
    # O hexágono do ícone atual vira um cubo isométrico com três faces.
    return (f'<path d="M32,6 L54.5,19 L32,32 L9.5,19 Z" fill="{c["hi"]}"/>'
            f'<path d="M9.5,19 L32,32 L32,58 L9.5,45 Z" fill="{c["acc"]}"/>'
            f'<path d="M32,32 L54.5,19 L54.5,45 L32,58 Z" fill="{c["lo"]}"/>')


def sym_play(c):
    # O triângulo facetado do Prisma deitado para a direita: o botão de jogar.
    return (f'<path d="M14,7 L57,32 L31,32 Z" fill="{c["hi"]}"/>'
            f'<path d="M14,57 L57,32 L31,32 Z" fill="{c["acc"]}"/>'
            f'<path d="M14,7 L31,32 L14,57 Z" fill="{c["lo"]}"/>')


HEX = [(32, 6), (54.5, 19), (54.5, 45), (32, 58), (9.5, 45), (9.5, 19)]
# As seis cores do arco-íris, leves, com a luz do cubo: as duas fatias de cima são a face clara, as da esquerda
# a média e as da direita a escura (a ordem das fatias é horária a partir do topo).
import math
HUES = [20, 55, 85, 145, 235, 300]              # OKLCH: vermelho, laranja, amarelo, verde, azul, roxo
FACE = [0, 2, 2, 1, 1, 0]                       # 0 topo, 1 esquerda, 2 direita


def oklch(L, C, h):
    # OKLCH para sRGB; a luminosidade é a percebida, então o amarelo da sombra escurece tanto quanto o azul.
    while True:
        a, b = C * math.cos(math.radians(h)), C * math.sin(math.radians(h))
        l, m, s_ = ((L + 0.3963377774 * a + 0.2158037573 * b) ** 3, (L - 0.1055613458 * a - 0.0638541728 * b) ** 3,
                    (L - 0.0894841775 * a - 1.2914855480 * b) ** 3)
        rgb = (4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s_,
               -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s_,
               -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s_)
        if all(-0.001 <= v <= 1.001 for v in rgb):
            break
        C -= 0.005  # fora do sRGB: menos croma, mesma luz
    enc = lambda v: 12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055
    return "#%02x%02x%02x" % tuple(round(min(1, max(0, enc(v))) * 255) for v in rgb)


def pastel(light, chroma):
    # Croma sobe na sombra: com a luz caindo e o croma fixo, o amarelo e o laranja ficam barrentos.
    return [oklch(light[f], chroma[f], h) for h, f in zip(HUES, FACE)]


PASTEL_DARK = pastel([0.92, 0.84, 0.76], [0.07, 0.10, 0.13])
PASTEL_LIGHT = pastel([0.88, 0.79, 0.70], [0.08, 0.11, 0.14])  # no fundo claro um pouco mais fundas para não sumir

def gema(colors, back):
    # Seis fatias que se encontram num ponto só, sem traço; o hexágono de fundo some com as frestas de borda.
    pts = " ".join(f"L{x},{y}" for x, y in HEX[1:])
    out = [f'<path transform="translate(32 32) scale(0.94) translate(-32 -32)" d="M{HEX[0][0]},{HEX[0][1]} {pts} Z" fill="{back}"/>']
    out += [f'<path d="M32,32 L{a[0]},{a[1]} L{b[0]},{b[1]} Z" fill="{col}"/>'
            for a, b, col in zip(HEX, HEX[1:] + HEX[:1], colors)]
    return "".join(out)


def sym_gema(c):
    # O hexágono atual com as seis fatias que ele já desenha, preenchidas em três tons.
    return gema([c[t] for t in ("hi", "acc", "lo", "acc", "lo", "hi")], c["acc"])


def sym_gema_cores(c):
    six = PASTEL_DARK if c is DARK else PASTEL_LIGHT
    return gema(six, six[4])


# Uma versão da Gema cores para cada cor dela: a mesma luz de cubo num matiz só; as duas fatias de cada face
# diferem um pouco na luz, para continuar parecendo gema e não o cubo liso.
CORES = dict(zip(["vermelho", "laranja", "amarelo", "verde", "azul", "roxo"], HUES))
FACET = [0.025, 0.025, -0.025, 0.025, -0.025, -0.025]


# Vermelho claro vira rosa e roxo claro vira lilás lavado: esses dois descem a luz e sobem o croma.
AJUSTE = {20: (-0.07, 0.06), 300: (-0.03, 0.04)}


def sym_mono(hue):
    dl, dc = AJUSTE.get(hue, (0, 0))

    def sym(c):
        light, chroma = (([0.92, 0.82, 0.72], [0.10, 0.13, 0.15]) if c is DARK else
                         ([0.86, 0.76, 0.66], [0.11, 0.14, 0.16]))
        six = [oklch(light[f] + d + dl, chroma[f] + dc, hue) for f, d in zip(FACE, FACET)]
        return gema(six, six[3])
    return sym


DIRS = {"a-cubo": sym_cubo, "b-play": sym_play, "c-gema": sym_gema, "d-gema-cores": sym_gema_cores}


def svg(w, h, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">'
            f'<title>Prisma Launcher</title>{body}</svg>\n')


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def build(name, sym, base=OUT):
    d = base / name
    pw, pbody = word("PRISMA", 20)
    lw, lbody = word("LAUNCHER", 20)
    k1 = 0.5             # PRISMA com 50 de altura
    k2 = 0.2             # LAUNCHER com 20, traço mais grosso e espaçado para ter a largura de PRISMA
    gap2 = 20 + (pw * k1 / k2 - lw) / 7
    lw, lbody = word("LAUNCHER", gap2)
    for suffix, c in (("", DARK), ("-on-light", LIGHT)):
        write(d / f"logo-icon{suffix}.svg", svg(64, 64, sym(c)))
        clip = lambda i, w: f'<clipPath id="cap{i}"><rect x="-20" y="0" width="{w + 40}" height="100"/></clipPath>'
        g = lambda i, ink, body, sw=S: (f'<g fill="none" stroke="{ink}" stroke-width="{sw}" stroke-linejoin="miter" '
                                  f'stroke-miterlimit="6" clip-path="url(#cap{i})">{body}</g>')
        body = (f'<defs>{clip(1, pw)}{clip(2, lw)}</defs>'
                f'<g transform="scale(2)">{sym(c)}</g>'
                f'<g transform="translate(156 22) scale({k1})">{g(1, c["ink"], pbody)}</g>'
                f'<g transform="translate(156 86) scale({k2})">{g(2, c["sub"], lbody, 22)}</g>')
        write(d / f"logo{suffix}.svg", svg(round(156 + pw * k1), 128, body))
    write(d / "logo-tile.svg", svg(64, 64, f'<rect width="64" height="64" rx="14" fill="{TILE}"/>'
                                          f'<g transform="translate(8 8) scale(0.75)">{sym(DARK)}</g>'))


def preview(dirs, file, title, intro):
    sizes = [16, 32, 64, 256]
    rows = []
    for name in dirs:
        cells = lambda f: "".join(f'<img src="{name}/{f}" width="{s}" height="{s}">' for s in sizes)
        label = name.split("/")[-1].split("-", 1)[-1].replace("-", " ").capitalize()
        rows.append(f"""<section><h2>{label}</h2>
<div class="pair"><div class="dark">{cells("logo-icon.svg")}</div><div class="light">{cells("logo-icon-on-light.svg")}</div></div>
<div class="pair"><div class="bar"><span>ícone do app</span>{cells("logo-tile.svg")}</div><div class="light"><span>ícone do app</span>{cells("logo-tile.svg")}</div></div>
<div class="pair"><div class="dark"><img src="{name}/logo.svg" height="40"><img src="{name}/logo.svg" height="80"></div>
<div class="light"><img src="{name}/logo-on-light.svg" height="40"><img src="{name}/logo-on-light.svg" height="80"></div></div>
</section>""")
    write(OUT / file, f"""<!doctype html><meta charset="utf-8"><title>{title}</title>
<style>body{{margin:0;padding:24px;background:#121b25;color:#e6eaf0;font:14px system-ui}}h1{{font-size:20px}}h2{{font-size:16px;margin:28px 0 8px}}
.pair{{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px}}
.pair>div{{display:flex;align-items:flex-end;gap:24px;padding:20px;border-radius:10px;flex-wrap:wrap}}
.dark{{background:#0c131b}}.light{{background:#f1f3f6;color:#0f1720}}.bar{{background:#202020}}span{{width:100%;font-size:12px;opacity:.6}}</style>
<h1>{title}</h1><p>{intro}</p>
{"".join(rows)}
""")


for n, f in DIRS.items():
    build(n, f)
preview(DIRS, "previa.html", "Prisma Launcher · direções de logo",
        "Mesma família do logo novo do Prisma (letras e facetas). Símbolo a 16, 32, 64 e 256 px nos dois fundos; "
        "ícone do app na placa do ícone atual; logo com o nome.")
for n, h in CORES.items():
    build(n, sym_mono(h), OUT / "cores")


def nome(c):
    # Só o nome, PRISMA sobre LAUNCHER e centrado: a abertura mostra o nome embaixo do símbolo.
    pw, pbody = word("PRISMA", 20)
    lw, _ = word("LAUNCHER", 20)
    lw2, lbody = word("LAUNCHER", 20 + (pw * 0.5 / 0.2 - lw) / 7)
    g = lambda i, ink, body, sw: (f'<g fill="none" stroke="{ink}" stroke-width="{sw}" stroke-linejoin="miter" '
                                  f'stroke-miterlimit="6" clip-path="url(#n{i})">{body}</g>')
    clip = lambda i, w: f'<clipPath id="n{i}"><rect x="-20" y="0" width="{w + 40}" height="100"/></clipPath>'
    body = (f'<defs>{clip(1, pw)}{clip(2, lw2)}</defs>'
            f'<g transform="scale(0.5)">{g(1, c["ink"], pbody, S)}</g>'
            f'<g transform="translate(0 64) scale(0.2)">{g(2, c["sub"], lbody, 22)}</g>')
    return svg(round(pw * 0.5), 84, body)


write(OUT / "nome.svg", nome(DARK))
write(OUT / "nome-on-light.svg", nome(LIGHT))
preview([f"cores/{n}" for n in CORES], "cores.html", "Prisma Launcher · Gema em cada cor",
        "A Gema cores em cada uma das seis cores dela, com a mesma luz de cubo.")
# Escolhida em 2026-11-28: D · Gema cores. Os SVGs vão para res/; a placa vira src-tauri/icons/prisma-mark.svg,
# de onde sai o resto: npx tauri icon src-tauri/icons/prisma-mark.svg -o <pasta temporária>, e copiar só os que já existem.
# Cada cor: o mesmo com res/cores/<cor>/logo-tile.svg em 1024, copiando só o 128x128.png para src-tauri/icons/cores/<cor>.png
# (ícone da janela e da bandeja quando a paleta é aquela cor, tray.rs).
for f in (OUT / "d-gema-cores").glob("*.svg"):
    write(OUT.parent.parent / "res" / f.name, f.read_text(encoding="utf-8"))
for f in (OUT / "cores").glob("*/*.svg"):
    write(OUT.parent.parent / "res" / "cores" / f.parent.name / f.name, f.read_text(encoding="utf-8"))
write(OUT.parent.parent / "src-tauri" / "icons" / "prisma-mark.svg",
      (OUT / "d-gema-cores" / "logo-tile.svg").read_text(encoding="utf-8").replace('width="64" height="64"', 'width="1024" height="1024"', 1))
