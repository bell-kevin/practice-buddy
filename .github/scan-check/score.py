"""Compares what was read with the known answer, bar by bar and note by note."""
import sys, json, struct, difflib, xml.etree.ElementTree as ET
from fractions import Fraction as F
STEP = dict(C=0, D=2, E=4, F=5, G=7, A=9, B=11)

def from_xml(path):
    """Per staff, per bar: a sorted list of (onset, midi, duration) in quarters."""
    staves = {}
    for pi, part in enumerate(ET.parse(path).getroot().findall('part')):
        div = 1
        for mi, m in enumerate(part.findall('measure')):
            t = last = F(0)
            for e in m:
                if e.tag == 'attributes' and e.find('divisions') is not None: div = int(e.find('divisions').text)
                dur = F(int(float(e.findtext('duration') or 0)), div)
                if e.tag == 'backup': t -= dur
                elif e.tag == 'forward': t += dur
                elif e.tag == 'note':
                    key = (pi, int(e.findtext('staff') or 1))
                    bars = staves.setdefault(key, {})
                    chord = e.find('chord') is not None
                    on = last if chord else t
                    p = e.find('pitch')
                    if p is not None and e.find('grace') is None:
                        midi = 12 * (int(p.findtext('octave')) + 1) + STEP[p.findtext('step')] + int(float(p.findtext('alter') or 0))
                        bars.setdefault(mi, set()).add((on, midi, dur))
                    if not chord: last = t; t += dur
    n = max((max(b) for b in staves.values() if b), default=-1) + 1
    return [[sorted(staves[k].get(i, ())) for i in range(n)] for k in sorted(staves)]

def from_midi(path, beats):
    """One staff holding every note, by bar. LilyPond writes one track per staff."""
    d = open(path, 'rb').read(); ntrk, div = struct.unpack('>HH', d[10:14]); at = 14; notes = []
    for _ in range(ntrk):
        size = struct.unpack('>I', d[at+4:at+8])[0]; i = at + 8; end = i + size; at = end; t = 0; status = 0; on = {}
        def var():
            nonlocal i
            v = 0
            while True:
                b = d[i]; i += 1; v = v << 7 | b & 127
                if b < 128: return v
        while i < end:
            t += var()
            if d[i] & 128: status = d[i]; i += 1
            if status == 255: i += 1; n = var(); i += n
            elif status in (240, 247): n = var(); i += n
            else:
                kind = status >> 4
                if kind in (12, 13): i += 1
                else:
                    a, b = d[i], d[i+1]; i += 2
                    if kind == 9 and b: on[a] = t
                    elif kind in (8, 9) and a in on: s0 = on.pop(a); notes.append((F(s0, div), a, F(t - s0, div)))
    n = int(max(o for o, _, _ in notes) // beats) + 1; bars = [[] for _ in range(n)]
    for o, p, l in notes: bars[int(o // beats)].append((o % beats, p, l))
    return [[sorted(b) for b in bars]]

def merged(staves):
    return [[sorted(x for s in staves for x in s[i]) for i in range(len(staves[0]))]] if staves else []

def compare(truth, read):
    res = {'staves': [len(truth), len(read)], 'bars': [len(truth[0]) if truth else 0, len(read[0]) if read else 0]}
    sig = lambda staves: [tuple(tuple(s[i]) for s in staves) for i in range(len(staves[0]))] if staves else []
    def right(a, b): return sum(x.size for x in difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks())
    T, R = sig(truth), sig(read)
    strip = lambda S: [tuple(tuple((o, p) for o, p, _ in s) for s in b) for b in S]
    pitch = lambda S: [tuple(tuple(p for _, p, _ in s) for s in b) for b in S]
    res['bars_perfect'] = right(T, R); res['bars_pitch_and_start_right'] = right(strip(T), strip(R)); res['bars_pitches_right'] = right(pitch(T), pitch(R))
    tn = rn = hit = 0
    for i, s in enumerate(truth):
        a = [p for b in s for _, p, _ in b]; b = [p for b in read[i] for _, p, _ in b] if i < len(read) else []
        tn += len(a); rn += len(b); hit += right(a, b)
    res['notes'] = {'on_page': tn, 'read': rn, 'matched': hit}
    return res

if __name__ == '__main__':
    print(json.dumps(compare(from_xml(sys.argv[1]), from_xml(sys.argv[2]))))
