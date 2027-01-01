-- DaVinci de mentira para las pruebas del montador: lo justo de su API de scripts, con las manías vistas en el de verdad (21.2.1 gratuito, 22/12/2026):
-- los títulos se meten empujando lo que haya, un nombre de línea de tiempo repetido devuelve nil, y la caja del primer título no se queda a la primera.
-- Necesita FALSO = { fps, lineas = { nombres }, v1 = { { en, dur } }, v2 = {…}, audio, letras = { nombres }, sinTitulos, sinTransiciones, sinImportar }. Al final, volcar() escribe lo que ha quedado.
local INICIO, log = 108000, {}
local function apuntar(...) log[#log + 1] = table.concat({ ... }, ' ') end
function printerr(t) print(t) end
local consola = false
fusion = { FontManager = { GetFontList = function() local o = {}; for _, n in ipairs(FALSO.letras or { 'Open Sans' }) do o[n] = {} end; return o end }, ShowConsole = function() consola = true end, Print = function(_, t) io.write(t) end }

local ajustes = { timelineFrameRate = FALSO.fps or 24, timelineResolutionWidth = '1920' }
local lineas, actual, primerTitulo = {}, nil, true
local Item = {}; Item.__index = Item
function Item:GetStart() return self.de end
function Item:GetEnd() return self.a end
function Item:SetEnd(f) self.a = f; return true end
function Item:SetName(n, sobra) assert(sobra == nil, 'SetName con argumentos de más'); self.nombre = n; return true end
function Item:SetFades(f) self.fundido = f.FadeIn; return true end
function Item:SetPosition(p) local d = self.a - self.de; self.tl:quitar(self); self.de, self.a, self.pista = p.startFrame, p.startFrame + d, p.trackIndex; self.tl:poner(self); return true end
function Item:AddTransition(o)
  if FALSO.sinTransiciones and o.category ~= 'audio' then return nil end
  if o.category == 'audio' then self.tl.fundidosAudio = self.tl.fundidosAudio + 1; return {} end
  self.tl.trans[#self.tl.trans + 1] = string.format('V%d@%d %s/%s %s %s %d', self.pista, self.de - INICIO, o.type, o.category, o.position, o.alignment, o.duration)
  table.insert(self.tl.pistas[self.pista], { de = self.de - 1, a = self.de + 1, pista = self.pista, transicion = true, GetStart = Item.GetStart, GetEnd = Item.GetEnd }); return {}
end
function Item:GetFusionCompByIndex()
  local it = self; self.texto = self.texto or {}
  return { FindToolByID = function(_, id) assert(id == 'TextPlus'); return {
    SetInput = function(_, k, v) if k == 'ElementShape2' and primerTitulo then primerTitulo = false; v = 1 end; it.texto[k] = v end, GetInput = function(_, k) return it.texto[k] end } end }
end
local Linea = {}; Linea.__index = Linea
function Linea:GetName() return self.nombre end
function Linea:GetStartFrame() return INICIO end
function Linea:GetStartTimecode() return '01:00:00:00' end
function Linea:GetTrackCount() return #self.pistas end
function Linea:AddTrack() self.pistas[#self.pistas + 1] = {}; return true end
function Linea:SetTrackName(t, i, n) apuntar('pista', t, i, n); return true end
function Linea:GetItemListInTrack(t, i) local o = {}; for k, v in ipairs(t == 'audio' and self.sonido or self.pistas[i] or {}) do o[k] = v end; return o end
function Linea:SetCurrentTimecode(tc) local h, m, s, f = tc:match('^(%d%d):(%d%d):(%d%d):(%d%d)$'); assert(h, 'código de tiempo raro: ' .. tostring(tc)); local b = math.floor(ajustes.timelineFrameRate + .5); self.cabezal = ((h * 60 + m) * 60 + s) * b + f; return true end
function Linea:AddMarker(f, color, nombre, nota) if self.marcas[f] then return false end; self.marcas[f] = true; apuntar('marca', f, color, nombre, nota); return true end
function Linea:quitar(it) for _, p in ipairs(self.pistas) do for k, x in ipairs(p) do if x == it then table.remove(p, k); return end end end end
function Linea:poner(it) while #self.pistas < it.pista do self.pistas[#self.pistas + 1] = {} end; table.insert(self.pistas[it.pista], it) end
function Linea:DeleteClips(l) for _, it in ipairs(l) do self:quitar(it) end; return true end
function Linea:InsertFusionTitleIntoTimeline(n)
  if FALSO.sinTitulos then return nil end
  for _, p in ipairs(self.pistas) do for _, x in ipairs(p) do if x.de >= self.cabezal then x.de = x.de + 150; x.a = x.a + 150 end end end -- empuja
  local it = setmetatable({ tl = self, de = self.cabezal, a = self.cabezal + 150, pista = 1, titulo = true, nombre = n }, Item); self:poner(it); return it
end
local function nueva(nombre)
  local tl = setmetatable({ nombre = nombre, pistas = { {} }, sonido = {}, marcas = {}, trans = {}, fundidosAudio = 0, cabezal = INICIO }, Linea)
  for i, l in ipairs({ FALSO.v1, FALSO.v2 }) do for _, q in ipairs(l or {}) do tl:poner(setmetatable({ tl = tl, de = INICIO + q[1], a = INICIO + q[1] + q[2], pista = i }, Item)) end end
  for _, q in ipairs(FALSO.v1) do tl.sonido[#tl.sonido + 1] = setmetatable({ tl = tl, de = INICIO + q[1], a = INICIO + q[1] + q[2], pista = 1 }, Item) end
  return tl
end
for _, n in ipairs(FALSO.lineas or {}) do lineas[#lineas + 1] = setmetatable({ nombre = n }, Linea) end
local carpetas = {}
local mp = {
  GetRootFolder = function() return { GetSubFolderList = function() return carpetas end } end,
  AddSubFolder = function(_, _, n) local f = { GetName = function() return n end }; carpetas[#carpetas + 1] = f; apuntar('carpeta', n); return f end, SetCurrentFolder = function() return true end,
  ImportMedia = function(_, l) for _, f in ipairs(l) do apuntar('video', f) end; return l end,
  ImportTimelineFromFile = function(_, f, o)
    if FALSO.sinImportar then return nil end
    for _, l in ipairs(lineas) do if l.nombre == o.timelineName then return nil end end
    apuntar('importar', f, o.timelineName, tostring(o.setProjectSettings)); actual = nueva(o.timelineName); lineas[#lineas + 1] = actual; return actual
  end,
}
local pr = {
  GetTimelineCount = function() return #lineas end, GetTimelineByIndex = function(_, i) return lineas[i] end, GetMediaPool = function() return mp end, SetCurrentTimeline = function() return true end,
  GetSettings = function() return ajustes end, SetSettings = function(_, t) for k, v in pairs(t) do if k == 'timelineFrameRate' then v = tonumber(v) end; ajustes[k] = v; apuntar('ajuste', k, tostring(v)) end; return true end,
}
resolve = { GetProjectManager = function() return { GetCurrentProject = function() if FALSO.sinProyecto then return nil end; return pr end } end, OpenPage = function(_, p) apuntar('pagina', p); return true end }

function volcar()
  print('@@CONSOLA ' .. tostring(consola)); for _, l in ipairs(log) do print('@@' .. (l:gsub('\n', '|'))) end
  if not actual then return end
  for i, p in ipairs(actual.pistas) do for _, x in ipairs(p) do if not x.transicion then print('@@' .. (x.titulo and 'titulo' or 'clip') .. ' V' .. i .. ' ' .. (x.de - INICIO) .. ' ' .. (x.a - INICIO) .. (x.titulo and (' ' .. tostring(x.texto.ElementShape2) .. ' ' .. x.texto.Font .. ' «' .. x.texto.StyledText:gsub('\n', '|') .. '»') or '')) end end end
  for _, t in ipairs(actual.trans) do print('@@trans ' .. t) end
  print('@@sonido ' .. actual.fundidosAudio)
end
