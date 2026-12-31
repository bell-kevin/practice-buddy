"""Writes the test pieces (all public-domain tunes) as MusicXML, the known answer for each page."""
import sys, os
D = 4  # divisions per quarter
LEN = {'w': 16, 'h.': 12, 'h': 8, 'q.': 6, 'q': 4, 'e': 2, 's': 1}
TYPE = {'w': 'whole', 'h.': 'half', 'h': 'half', 'q.': 'quarter', 'q': 'quarter', 'e': 'eighth', 's': '16th'}

def note(tok, voice, staff, beam, stem):
    p, l = tok.rsplit(':', 1)
    out = ''
    for i, one in enumerate(p.split('+')):
        if one == 'r': body = '<rest/>'
        else:
            alter = one.count('#') - one.count('b')
            body = f'<pitch><step>{one[0]}</step>' + (f'<alter>{alter}</alter>' if alter else '') + f'<octave>{one[-1]}</octave></pitch>'
        out += '<note>' + ('<chord/>' if i else '') + body + f'<duration>{LEN[l]}</duration><voice>{voice}</voice><type>{TYPE[l]}</type>' + ('<dot/>' if '.' in l else '')
        if stem and one != 'r' and l != 'w': out += f'<stem>{stem}</stem>'
        out += f'<staff>{staff}</staff>'
        if not i:
            for n, b in enumerate(beam): out += f'<beam number="{n+1}">{b}</beam>'
        out += '</note>'
    return out

def bar(tokens, voice, staff, stem=None):
    toks = tokens.split(); out = ''; pos = 0; starts = []
    for t in toks: starts.append(pos); pos += LEN[t.rsplit(':', 1)[1]]
    short = lambda i: 0 <= i < len(toks) and toks[i].rsplit(':', 1)[1] in 'es' and not toks[i].startswith('r')
    for i, t in enumerate(toks):
        beam = []
        if short(i):
            same = lambda j: short(j) and starts[j] // D == starts[i] // D
            b, a = same(i - 1), same(i + 1)
            if a or b:
                kind = 'continue' if a and b else 'begin' if a else 'end'
                beam = [kind] * (2 if t.endswith(':s') else 1)
        out += note(t, voice, staff, beam, stem)
    return out, pos

def score(title, fifths, beats, clefs, staves):
    """staves: per staff a list of voices, each a list of bars."""
    xml = f'<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>{title}</work-title></work><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">'
    n = len(staves[0][0])
    for m in range(n):
        xml += f'<measure number="{m+1}">'
        if m == 0:
            xml += f'<attributes><divisions>{D}</divisions><key><fifths>{fifths}</fifths></key><time><beats>{beats}</beats><beat-type>4</beat-type></time><staves>{len(staves)}</staves>'
            for i, c in enumerate(clefs): xml += f'<clef number="{i+1}"><sign>{c}</sign><line>{2 if c=="G" else 4}</line></clef>'
            xml += '</attributes>'
        v = 0; first = True
        for s, voices in enumerate(staves):
            for k, bars in enumerate(voices):
                v += 1
                if not first: xml += f'<backup><duration>{beats*D}</duration></backup>'
                first = False
                stem = None if len(voices) == 1 else ('up' if k == 0 else 'down')
                body, length = bar(bars[m], v, s + 1, stem)
                assert length == beats * D, (title, m + 1, s, k, length)
                xml += body
        if m == n - 1: xml += '<barline location="right"><bar-style>light-heavy</bar-style></barline>'
        xml += '</measure>'
    return xml + '</part></score-partwise>'

def q(line): return [' '.join(f'{p}:q' for p in b.split()) for b in line.split('|')]
ode = ['B4:q B4:q C5:q D5:q','D5:q C5:q B4:q A4:q','G4:q G4:q A4:q B4:q','B4:q. A4:e A4:h','B4:q B4:q C5:q D5:q','D5:q C5:q B4:q A4:q','G4:q G4:q A4:q B4:q','A4:q. G4:e G4:h',
       'A4:q A4:q B4:q G4:q','A4:q B4:e C5:e B4:q G4:q','A4:q B4:e C5:e B4:q A4:q','G4:q A4:q D4:h','B4:q B4:q C5:q D5:q','D5:q C5:q B4:q A4:q','G4:q G4:q A4:q B4:q','A4:q. G4:e G4:h']
def arp(a): return ' '.join(f'{p}:s' for p in (a.split() * 2))
cello = [arp('G2 D3 B3 A3 B3 D3 B3 D3'), arp('G2 E3 C4 B3 C4 E3 C4 E3'), arp('G2 F#3 C4 B3 C4 F#3 C4 F#3'), arp('G2 G3 B3 A3 B3 G3 B3 G3'),
         'G2:q D3:q B3:h', 'C4:q. B3:e A3:q G3:q', 'F#3:e G3:e A3:e F#3:e D3:q C3:q', 'B2:q A2:q G2:h']
hymn = {'S': 'G4 G4 F#4 E4|D4 G4 A4 B4|B4 B4 B4 A4|G4 C5 B4 A4|G4 A4 B4 A4|G4 E4 F#4 G4|D5 B4 G4 A4|C5 B4 A4 G4',
        'A': 'D4 D4 D4 C4|B3 D4 D4 D4|D4 D4 D4 D4|D4 E4 D4 D4|D4 D4 D4 D4|D4 C4 C4 B3|G4 G4 E4 D4|E4 D4 D4 D4',
        'T': 'B3 B3 A3 G3|G3 B3 A3 G3|G3 G3 G3 F#3|G3 G3 G3 F#3|B3 A3 G3 F#3|G3 G3 A3 G3|B3 D4 B3 A3|G3 G3 F#3 B3',
        'B': 'G3 G3 D3 E3|G3 G3 F#3 G3|G3 G3 G3 D3|B2 C3 D3 D3|G3 F#3 G3 D3|B2 C3 A2 G2|G3 G3 E3 F#3|C3 D3 D3 G2'}
rh = ['D5:q G4:e A4:e B4:e C5:e','D5:q G4:q G4:q','E5:q C5:e D5:e E5:e F#5:e','G5:q G4:q G4:q','C5:q D5:e C5:e B4:e A4:e','B4:q C5:e B4:e A4:e G4:e','F#4:q G4:e A4:e B4:e G4:e','A4:h.']
lh = ['G3+B3+D4:h A3:q','B3:h.','C4:h.','B3:h.','A3:h.','G3:h.','D4:q B3:q G3:q','D4:q D3:e C4:e B3:e A3:e']
rh += rh[:6] + ['A4:q B4:e A4:e G4:e F#4:e','G4:h.']; lh += ['G3+B3+D4:h A3:q','G3:q B3:q G3:q','C4:h.','B3:q C4:e B3:e A3:e G3:e','A3:h F#3:q','G3:h B3:q','C4:q D4:q D3:q','G3:h.']
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
for name, xml in {
    'check': score('', 1, 4, 'G', [[ode[:4]]]),
    'melody': score('Ode to Joy', 1, 4, 'G', [[ode]]),
    'cello': score('Cello study', 1, 4, 'F', [[cello]]),
    'hymn': score('Old Hundredth', 1, 4, 'GF', [[q(hymn['S']), q(hymn['A'])], [q(hymn['T']), q(hymn['B'])]]),
    'piano': score('Minuet in G', 1, 3, 'GF', [[rh], [lh]]),
}.items(): open(f'{out}/{name}.musicxml', 'w').write(xml)
