# cuts the recording at the film's start and lays the narration clips at the start of their scenes
import sys, json, subprocess, os
raw, out = sys.argv[1], sys.argv[2]
r = json.load(open(raw + '.json'))
here = os.path.dirname(os.path.abspath(__file__))
cmd = ['ffmpeg', '-y', '-v', 'error', '-ss', f"{r['offset']:.3f}", '-i', r['path']]
parts = []; n = 0
for m in r['marks']:
    clip = f"{here}/vo/{m['id']}.mp3"
    if not os.path.exists(clip): continue
    cmd += ['-i', clip]; n += 1
    d = int((m['t'] + 0.5) * 1000)
    parts.append(f"[{n}:a]adelay={d}|{d},volume=1.6[a{n}]")
flt = ';'.join(parts) + ';' + ''.join(f"[a{i}]" for i in range(1, n + 1)) + f"amix=inputs={n}:normalize=0:dropout_transition=0,apad[aout]"
cmd += ['-filter_complex', flt, '-map', '0:v', '-map', '[aout]', '-t', f"{r['total']:.2f}", '-r', '25', '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out]
subprocess.run(cmd, check=True)
print(out, round(r['total'], 1), 's', round(os.path.getsize(out) / 1e6, 1), 'MB')
