import sys,re,subprocess,json,os
name,prefix=sys.argv[1],sys.argv[2]
lines=[l.strip() for l in open(name+'.txt') if l.strip()]
out=subprocess.run(['ffmpeg','-hide_banner','-i',name+'.mp3','-af','silencedetect=noise=-38dB:d=0.2','-f','null','-'],capture_output=True,text=True).stderr
st=[float(x) for x in re.findall(r'silence_start: ([0-9.]+)',out)]; en=[float(x) for x in re.findall(r'silence_end: ([0-9.]+)',out)]
sil=list(zip(st,en)); dur=float(subprocess.run(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',name+'.mp3'],capture_output=True,text=True).stdout)
# model: speaking time ~ chars, each sentence end adds a pause
def weight(l): return len(l)+ 6*len(re.findall(r'[.?:]',l)) + 2*l.count(',')
w=[weight(l) for l in lines]; tot=sum(w); cuts=[0.0]; acc=0
used=set()
for i,l in enumerate(lines[:-1]):
    acc+=w[i]; exp=dur*acc/tot
    # refine expectation with drift from previous cut
    best=min((s for s in sil if s not in used and s[1]-s[0]>=0.3), key=lambda s: abs((s[0]+s[1])/2-exp))
    used.add(best); cuts.append((best[0]+best[1])/2)
cuts.append(dur)
os.makedirs('../vo',exist_ok=True)
for i,l in enumerate(lines):
    a,b=cuts[i],cuts[i+1]; d=b-a
    print(f"{prefix}{i+1:02d} {a:6.2f}-{b:6.2f} {d:5.2f}s  {len(l)/d:4.1f} c/s  exp-drift  | {l[:60]}")
    subprocess.run(['ffmpeg','-y','-v','error','-ss',f'{max(0,a-0.02):.3f}','-to',f'{b:.3f}','-i',name+'.mp3','-af','afade=t=in:d=0.03,areverse,afade=t=in:d=0.06,areverse','-c:a','libmp3lame','-q:a','2',f'../vo/{prefix}{i+1:02d}.mp3'])
