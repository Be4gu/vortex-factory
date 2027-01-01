-- Un DaVinci de mentira para probar el programa del menú sin abrir el de verdad: apunta lo que se le pide y lo escribe en líneas.
local FPS, INI = 30000 / 1001, 108000
local function fuera(...) local t = {}; for _, x in ipairs({ ... }) do t[#t + 1] = tostring(x) end; print(table.concat(t, '|')) end
bmd = { wait = function() end }
fusion = { ShowConsole = function() fuera('CONSOLA') end, Print = function(_, t) fuera('DICE', (t:gsub('\n', ' / '))) end, FontManager = { GetFontList = function() return {} end } }
local pistas = { video = { {}, {} }, audio = { {} } }
local function clip(o) -- un clip puesto en la línea de tiempo
  function o:GetStart() return o.ini end; function o:GetEnd() return o.ini + o.dur end; function o:GetDuration() return o.dur end
  function o:SetEnd(f) o.dur = f - o.ini; return true end
  function o:SetProperties(p) if FALLA_VOLUMEN then return false end; o.db = p.AudioVolume; return true end
  function o:SetFades(f) o.entra, o.sale = f.FadeIn, f.FadeOut; return true end
  function o:AddTransition(t) fuera('TRANS', t.type, t.position, t.duration, o.ini - INI, o.pista or 1); return {} end
  return o
end
local tl = {}
function tl:GetStartFrame() return INI end; function tl:GetStartTimecode() return '01:00:00:00' end; function tl:SetCurrentTimecode() return true end
function tl:GetItemListInTrack(t, i) return pistas[t][i] end; function tl:GetTrackCount(t) return #pistas[t] end
function tl:AddTrack(t) pistas[t][#pistas[t] + 1] = {}; return true end; function tl:SetTrackName(t, i, n) fuera('PISTA', t, i, n); return true end
function tl:SetTrackEnable(t, i, si) fuera('APAGA', t, i, si); return true end; function tl:AddMarker(f, c, n, x) fuera('MARCA', f, c, n, x); return true end
local dir = { clips = {} }
function dir:GetClipList() return dir.clips end; function dir:GetSubFolderList() return {} end; function dir:GetName() return '' end
local mp = {}
function mp:GetRootFolder() return dir end; function mp:AddSubFolder() return dir end; function mp:SetCurrentFolder() return true end; function mp:GetCurrentFolder() return dir end
function mp:ImportMedia(l) for _, f in ipairs(l) do if not (FALTA and f:find(FALTA, 1, true)) then local c = { f = f }; function c:GetClipProperty() return { ['File Path'] = f } end; dir.clips[#dir.clips + 1] = c end end; return {} end
function mp:ImportTimelineFromFile()
  for i = 1, CORTES do pistas.video[1][i] = clip({ ini = INI + i * 10, dur = 10 }); pistas.audio[1][i] = clip({ ini = INI + i * 10, dur = 10 }) end; for i = 1, ENCIMA do pistas.video[2][i] = clip({ ini = INI, dur = 5 }) end; return tl
end
function mp:AppendToTimeline(l)
  local q = l[1]; local t = q.mediaType == 2 and 'audio' or 'video'; local it = clip({ ini = q.recordFrame, dur = q.endFrame and q.endFrame - q.startFrame + (INCLUYE and 1 or 0) or 100, pista = q.trackIndex, tipo = t, f = q.mediaPoolItem.f, de = q.startFrame })
  local p = pistas[t][q.trackIndex]; p[#p + 1] = it; return { it }
end
local pr = {}
function pr:GetTimelineCount() return 0 end; function pr:SetSettings() return true end; function pr:GetSettings() return { timelineFrameRate = 29.97 } end; function pr:GetMediaPool() return mp end; function pr:SetCurrentTimeline() return true end
resolve = { OpenPage = function() return true end, GetProjectManager = function() return { GetCurrentProject = function() return pr end } end }
function volcar() for _, t in ipairs({ 'video', 'audio' }) do for i, p in ipairs(pistas[t]) do for _, c in ipairs(p) do if c.f then fuera('CLIP', t, i, c.ini - INI, c.dur, c.de or '', c.db or '', c.entra or '', c.sale or '', c.f) end end end end end
