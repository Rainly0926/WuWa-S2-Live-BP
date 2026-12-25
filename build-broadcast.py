from pathlib import Path
r=Path(__file__).resolve().parent
parts=['broadcast-model.js', 'broadcast-session.js', 'broadcast-sfx.js', 'broadcast-capacity.js', 'broadcast-controls.js', 'broadcast.js', 'stream-signaling.js', 'broadcast-receiver.js', 'live-media.js', 'broadcast-fit.js', 'broadcast-fullscreen.js']
(r/'broadcast-runtime.js').write_text('// 统一播出运行包\n'+''.join('\n// '+n+'\n'+(r/n).read_text(encoding='utf-8')+'\n' for n in parts),encoding='utf-8')
print('已更新 broadcast-runtime.js')
