#!/usr/bin/env python3
"""Flat menu illustrations for Kasir Es Teh. No gradients, no text, no emoji.
One consistent system: cream ground, solid tint disc, ink outline, cyan straw."""
import math, os

INK = "#17303A"
CREAM = "#F6F0E4"
CYAN = "#0A7C9C"
OUT = os.path.dirname(os.path.abspath(__file__))

def leaf(x, y, rot, scale=1.0, fill="#4E8A4C"):
    return (f'<g transform="translate({x} {y}) rotate({rot}) scale({scale})">'
            f'<path d="M0 0 Q38 -58 112 -64 Q100 8 26 30 Q6 22 0 0 Z" fill="{fill}" '
            f'stroke="{INK}" stroke-width="7" stroke-linejoin="round"/>'
            f'<path d="M8 2 Q52 -24 100 -52" fill="none" stroke="{INK}" '
            f'stroke-width="5" stroke-linecap="round" opacity="0.45"/></g>')

def jasmine(x, y, scale=1.0, rot=0):
    petals = "".join(
        f'<ellipse cx="0" cy="-36" rx="21" ry="40" transform="rotate({a})" '
        f'fill="#FFFDF6" stroke="{INK}" stroke-width="6"/>' for a in range(0, 360, 72))
    return (f'<g transform="translate({x} {y}) rotate({rot}) scale({scale})">{petals}'
            f'<circle r="15" fill="#E9B44C" stroke="{INK}" stroke-width="6"/></g>')

def ice(x, y, s, rot):
    return (f'<rect x="{-s/2}" y="{-s/2}" width="{s}" height="{s}" rx="18" '
            f'transform="translate({x} {y}) rotate({rot})" fill="#EAF4F6" '
            f'fill-opacity="0.92" stroke="{INK}" stroke-opacity="0.5" stroke-width="5"/>')

def glass(tea, tint, inner="", layers="", top_extra=""):
    straw = (f'<g><polygon points="492,285 568,92 612,110 538,298" fill="{CYAN}" '
             f'stroke="{INK}" stroke-width="8" stroke-linejoin="round"/>'
             f'<clipPath id="strawclip"><polygon points="492,285 568,92 612,110 538,298"/></clipPath>'
             f'<g clip-path="url(#strawclip)" stroke="#FFFFFF" stroke-width="13">'
             + "".join(f'<line x1="{470+i*8}" y1="{250-i*38}" x2="{560+i*8}" y2="{205-i*38}"/>'
                       for i in range(5)) + '</g></g>')
    body = f'''
    <clipPath id="glassclip"><path d="M322 242 L578 242 L551 738 Q549 764 523 764 L377 764 Q351 764 349 738 Z"/></clipPath>
    <g clip-path="url(#glassclip)">
      <rect x="310" y="230" width="280" height="545" fill="#FFFDF7"/>
      {layers if layers else f'<path d="M310 302 Q380 282 450 302 T590 302 L590 775 L310 775 Z" fill="{tea}"/>'}
      {inner}
      {ice(398,372,94,-12)}{ice(492,448,86,14)}{ice(408,552,82,8)}{ice(498,632,70,-16)}
      <rect x="356" y="310" width="26" height="370" rx="13" fill="#FFFFFF" opacity="0.28"/>
      <circle cx="540" cy="560" r="7" fill="#FFFFFF" opacity="0.55"/>
      <circle cx="528" cy="610" r="5" fill="#FFFFFF" opacity="0.55"/>
      <circle cx="372" cy="660" r="6" fill="#FFFFFF" opacity="0.5"/>
    </g>
    <path d="M322 242 L578 242 L551 738 Q549 764 523 764 L377 764 Q351 764 349 738 Z"
      fill="none" stroke="{INK}" stroke-width="10" stroke-linejoin="round"/>
    <ellipse cx="450" cy="242" rx="132" ry="24" fill="#FFFDF7" stroke="{INK}" stroke-width="9"/>
    <ellipse cx="450" cy="242" rx="110" ry="15" fill="{tea}"/>
    {top_extra}'''
    # straw redrawn above the rim only, so it reads as going into the drink
    straw_top = (f'<clipPath id="topclip"><rect x="430" y="0" width="260" height="246"/></clipPath>'
                 f'<g clip-path="url(#topclip)">{straw}</g>')
    return straw + body + straw_top

def garnish_leci():
    dots = "".join(f'<circle cx="{x}" cy="{y}" r="7" fill="#A83E40"/>'
                   for x, y in [(565,655),(605,640),(640,675),(580,715),(625,725),(660,640),(555,695)])
    dots2 = "".join(f'<circle cx="{x}" cy="{y}" r="6" fill="#A83E40"/>'
                    for x, y in [(672,578),(705,562),(730,592),(688,616),(722,624)])
    return (leaf(600, 548, -30, 1.0) +
            f'<path d="M700 540 Q716 512 742 500" fill="none" stroke="#7A4A2B" stroke-width="9" stroke-linecap="round"/>'
            f'<circle cx="702" cy="596" r="62" fill="#D2605C" stroke="{INK}" stroke-width="9"/>{dots2}'
            f'<circle cx="605" cy="688" r="80" fill="#C9504E" stroke="{INK}" stroke-width="9"/>{dots}')

def garnish_lemon():
    cx, cy, r = 632, 662, 96
    lines = "".join(
        f'<line x1="{cx}" y1="{cy}" x2="{cx+76*math.cos(math.radians(a)):.0f}" '
        f'y2="{cy+76*math.sin(math.radians(a)):.0f}" stroke="#DFAE2E" stroke-width="8"/>'
        for a in range(15, 360, 45))
    return (leaf(600, 560, -38, 1.0) +
            f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="#EFC93F" stroke="{INK}" stroke-width="9"/>'
            f'<circle cx="{cx}" cy="{cy}" r="78" fill="#F8E9A8"/>{lines}'
            f'<circle cx="{cx}" cy="{cy}" r="12" fill="#F8E9A8"/>')

def garnish_manis():
    cube = lambda x, y, rot: (f'<g transform="translate({x} {y}) rotate({rot})">'
        f'<rect x="-50" y="-50" width="112" height="112" rx="14" fill="#FFFDF7" stroke="{INK}" stroke-width="8"/>'
        f'<circle cx="-16" cy="-12" r="5" fill="#D8CDB8"/><circle cx="14" cy="8" r="5" fill="#D8CDB8"/>'
        f'<circle cx="-4" cy="24" r="4" fill="#D8CDB8"/></g>')
    return (leaf(598, 612, -58, 1.1) + leaf(590, 705, -6, 0.95, "#3F7A44")
            + cube(682, 702, -10) + cube(648, 598, 14))

def garnish_markisa():
    seeds = "".join(f'<ellipse cx="{x}" cy="{y}" rx="7" ry="10" transform="rotate({r} {x} {y})" fill="#5B4632"/>'
                    for x, y, r in [(-42,-18,20),(-8,-30,-15),(30,-16,35),(-52,12,-30),(-16,6,10),
                                    (20,14,-20),(48,4,15),(-30,32,40),(8,36,-35),(42,30,5)])
    return (leaf(585, 572, -35, 0.95) +
            f'<g transform="translate(638 672) rotate(-16)">'
            f'<ellipse rx="108" ry="84" fill="#5B3A5E" stroke="{INK}" stroke-width="9"/>'
            f'<ellipse rx="88" ry="65" fill="#FFF3D6"/>'
            f'<ellipse rx="76" ry="54" fill="#E9A83A"/>{seeds}</g>')

def garnish_susu():
    return (f'<g transform="translate(652 628) scale(1.38)">'
            f'<path d="M-26 -92 L26 -92 L44 -42 Q58 -18 58 12 L58 70 Q58 94 34 94 L-34 94 '
            f'Q-58 94 -58 70 L-58 12 Q-58 -18 -44 -42 Z" fill="#FFFDF7" stroke="{INK}" '
            f'stroke-width="9" stroke-linejoin="round"/>'
            f'<path d="M-58 30 Q0 12 58 30 L58 70 Q58 94 34 94 L-34 94 Q-58 94 -58 70 Z" fill="#F1E4CF"/>'
            f'<path d="M-58 -2 L58 -2 L58 34 Q0 16 -58 34 Z" fill="{CYAN}"/>'
            f'<circle cy="14" r="13" fill="#FFFDF7"/>'
            f'<rect x="-31" y="-120" width="62" height="30" rx="9" fill="{CYAN}" stroke="{INK}" stroke-width="8"/>'
            f'</g>')

def garnish_melati():
    return (leaf(560, 700, -18, 1.05) + leaf(600, 600, -62, 0.9, "#3F7A44")
            + jasmine(662, 688, 1.05, 12) + jasmine(588, 596, 0.72, -18))

DRINKS = {
    "es-teh-leci": dict(tea="#E0A458", tint="#F0D8D2", garnish=garnish_leci,
        inner='<circle cx="430" cy="690" r="34" fill="#FFF6EA" opacity="0.9"/>'
              '<circle cx="492" cy="712" r="27" fill="#FFF6EA" opacity="0.85"/>'),
    "es-teh-lemon": dict(tea="#DFA83E", tint="#F3E4B4", garnish=garnish_lemon,
        inner='<circle cx="508" cy="352" r="34" fill="#F2D24B" stroke="#17303A" stroke-opacity="0.45" stroke-width="5"/>'
              '<circle cx="508" cy="352" r="24" fill="#F8E9A8"/>'),
    "es-teh-manis": dict(tea="#B96A28", tint="#EBDCC4", garnish=garnish_manis),
    "es-teh-markisa": dict(tea="#D98E32", tint="#EFDFC2", garnish=garnish_markisa,
        inner="".join(f'<ellipse cx="{x}" cy="{y}" rx="6" ry="9" fill="#5B4632" opacity="0.8"/>'
                      for x, y in [(420,660),(462,692),(500,655),(442,722),(512,716)])),
    "es-teh-susu": dict(tea="#C98A4E", tint="#E9DFD2", garnish=garnish_susu,
        layers='<rect x="310" y="230" width="280" height="545" fill="#F3E3CB"/>'
               '<path d="M310 300 Q380 280 450 300 T590 300 L590 545 Q520 585 450 548 Q380 512 310 552 Z" fill="#C98A4E"/>'
               '<path d="M340 560 Q430 610 520 552" fill="none" stroke="#FFF6EA" stroke-width="16" stroke-linecap="round" opacity="0.75"/>'),
    "teh-melati": dict(tea="#D9A95C", tint="#DCE7CF", garnish=garnish_melati,
        top_extra=jasmine(392, 238, 0.5, 10)),
}

def indomie():
    strands = ""
    for i, x in enumerate(range(498, 684, 16)):
        sway = 34 if i % 2 else -30
        strands += (f'<path d="M590 428 Q{x+sway} 500 {x} 564" fill="none" stroke="{INK}" '
                    f'stroke-width="17" stroke-linecap="round"/>'
                    f'<path d="M590 428 Q{x+sway} 500 {x} 564" fill="none" stroke="#E9B44C" '
                    f'stroke-width="11" stroke-linecap="round"/>')
    arcs = ""
    for (x, y, r) in [(330,548,66),(445,532,78),(555,548,64),(390,566,58),(505,568,56),(300,578,46),(470,552,52),(600,574,44)]:
        arcs += (f'<path d="M{x-r} {y} Q{x} {y-r*0.62:.0f} {x+r} {y}" fill="none" '
                 f'stroke="{INK}" stroke-width="20" stroke-linecap="round"/>'
                 f'<path d="M{x-r} {y} Q{x} {y-r*0.62:.0f} {x+r} {y}" fill="none" '
                 f'stroke="#E9B44C" stroke-width="13" stroke-linecap="round"/>')
    chili = "".join(f'<circle cx="{x}" cy="{y}" r="16" fill="#C93B2E" stroke="{INK}" stroke-width="5"/>'
                    f'<circle cx="{x}" cy="{y}" r="6" fill="#F6E3C8"/>'
                    for x, y in [(618,540),(262,566),(478,596)])
    scallion = "".join(f'<circle cx="{x}" cy="{y}" r="9" fill="#4E8A4C" stroke="{INK}" stroke-width="4"/>'
                       for x, y in [(368,512),(520,516),(300,596),(580,592),(430,556)])
    return f'''
    <path d="M300 300 Q272 252 302 208 Q330 166 304 122" fill="none" stroke="{INK}" stroke-width="9" stroke-linecap="round" opacity="0.32"/>
    <path d="M392 316 Q366 270 394 228" fill="none" stroke="{INK}" stroke-width="9" stroke-linecap="round" opacity="0.32"/>
    <line x1="584" y1="442" x2="800" y2="202" stroke="{INK}" stroke-width="23" stroke-linecap="round"/>
    <line x1="584" y1="442" x2="800" y2="202" stroke="#8A5A33" stroke-width="15" stroke-linecap="round"/>
    <line x1="618" y1="460" x2="828" y2="266" stroke="{INK}" stroke-width="23" stroke-linecap="round"/>
    <line x1="618" y1="460" x2="828" y2="266" stroke="#8A5A33" stroke-width="15" stroke-linecap="round"/>
    {strands}
    <ellipse cx="450" cy="568" rx="268" ry="60" fill="#FFFDF7" stroke="{INK}" stroke-width="10"/>
    <ellipse cx="450" cy="568" rx="234" ry="45" fill="#C97A2E"/>
    {arcs}
    <g transform="translate(318 540) rotate(-10)">
      <path d="M-82 2 Q-72 -42 -20 -45 Q32 -50 64 -28 Q88 -8 70 18 Q48 45 -8 43 Q-64 41 -82 2 Z"
        fill="#FFFDF7" stroke="{INK}" stroke-width="8" stroke-linejoin="round"/>
      <circle cx="-14" cy="-8" r="27" fill="#E9A13B" stroke="{INK}" stroke-width="7"/>
    </g>
    {chili}{scallion}
    <path d="M186 572 Q212 758 362 792 L538 792 Q688 758 714 572 Q584 630 450 630 Q316 630 186 572 Z"
      fill="{CYAN}" stroke="{INK}" stroke-width="10" stroke-linejoin="round"/>
    <path d="M238 668 Q450 716 662 668" fill="none" stroke="#FFFFFF" stroke-width="12" stroke-linecap="round" opacity="0.85"/>
    <ellipse cx="450" cy="792" rx="118" ry="16" fill="{INK}" opacity="0.14"/>'''

def page(tint, content):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900" viewBox="0 0 900 900">'
            f'<rect width="900" height="900" fill="{CREAM}"/>'
            f'<circle cx="450" cy="438" r="332" fill="{tint}"/>'
            f'<ellipse cx="450" cy="782" rx="248" ry="27" fill="{INK}" opacity="0.13"/>'
            f'{content}</svg>')

for name, cfg in DRINKS.items():
    svg = page(cfg["tint"], '<g transform="translate(-38 6)">'
               + glass(cfg["tea"], cfg["tint"], cfg.get("inner", ""),
                       cfg.get("layers", ""), cfg.get("top_extra", ""))
               + cfg["garnish"]() + '</g>')
    open(os.path.join(OUT, name + ".svg"), "w").write(svg)

open(os.path.join(OUT, "indomie-goreng.svg"), "w").write(page("#F0DCC4", indomie()))
print("svg written:", sorted(f for f in os.listdir(OUT) if f.endswith(".svg")))
