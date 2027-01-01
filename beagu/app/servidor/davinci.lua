-- Beagu Studio: monta en DaVinci el guion que has preparado en la app (pestaña Brutos).
-- Lo escribe la app cada vez que pulsas «Montar en DaVinci». Crea una línea de tiempo NUEVA en el proyecto que tengas abierto: no cambia ni borra nada de lo que ya hay.
-- Para la versión gratuita: sin ventanas propias (son de Studio) y sin leer ni escribir archivos.
local D = nil -- DATOS

local avisos = {}
local function aviso(t) avisos[#avisos + 1] = t end
-- los mensajes salen en la consola de DaVinci, que se abre sola si hay algo que contar. Con fusion:Print: lo que un script del menú escribe con print() no se ve
local function decir(titulo, ensenar)
  if ensenar then pcall(function() fusion:ShowConsole(true) end) end
  local t = '\n======== Beagu Studio ========\n' .. titulo .. '\n'
  for _, a in ipairs(avisos) do t = t .. ' - ' .. a .. '\n' end
  pcall(function() fusion:Print(t) end)
end
local function num(v) return tonumber(v) or tonumber(tostring(v or ''):match('^[%d%.]+')) end

-- deja que DaVinci acabe lo suyo (cambiar de página, sacar las miniaturas). Sin esto se queda parado: guarda el proyecto y espera 3 s por cada vídeo
local function respiro(s) if bmd and bmd.wait then pcall(bmd.wait, s) end end

-- el proyecto: si está vacío se prepara; si ya tiene montajes, solo se comprueba que vaya a la misma velocidad
local function preparar(pr)
  if pr:GetTimelineCount() == 0 then
    pr:SetSettings({ timelineFrameRate = D.fpsTexto })
    pr:SetSettings({ timelineResolutionWidth = tostring(D.w), timelineResolutionHeight = tostring(D.h) })
    pr:SetSettings({ timelineInputResMismatchBehavior = 'scaleToCrop' }) -- el móvil graba casi en 16:9: sin esto quedan dos rayas negras a los lados
  end
  local fps = num(pr:GetSettings().timelineFrameRate)
  if fps and math.abs(fps - D.fps) < .02 then return true end
  return false, 'Este proyecto va a ' .. tostring(fps) .. ' fotogramas por segundo y tus vídeos a ' .. D.fpsTexto .. '. Crea un proyecto nuevo (File > New Project) y vuelve a lanzarlo desde Workspace > Scripts: con uno vacío se ajusta solo.'
end
local function nombreLibre(pr)
  local usados, nombre, n = {}, D.titulo, 2
  for i = 1, pr:GetTimelineCount() do local t = pr:GetTimelineByIndex(i); if t then usados[t:GetName()] = true end end
  while usados[nombre] do nombre = D.titulo .. ' (' .. n .. ')'; n = n + 1 end
  return nombre
end
local function carpeta(mp)
  local raiz = mp:GetRootFolder()
  for _, f in ipairs(raiz:GetSubFolderList() or {}) do if f:GetName() == D.carpeta then return f end end
  return mp:AddSubFolder(raiz, D.carpeta)
end

-- un rótulo. DaVinci mete los títulos EMPUJANDO lo que haya: por eso se crea muy lejos del final y luego se lleva a su sitio
local ESTILO = { { 'Style', 'Bold' }, { 'Size', .055 }, { 'HorizontalLeftCenterRight', -1 }, { 'VerticalTopCenterBottom', 1 }, { 'Center', { .06, .1 } }, { 'Red1', 1 }, { 'Green1', 1 }, { 'Blue1', 1 },
  { 'Enabled2', 1 }, { 'ElementShape2', 2 }, { 'Level2', 0 }, { 'Red2', .024 }, { 'Green2', .157 }, { 'Blue2', .192 }, { 'Opacity2', .85 }, { 'ExtendHorizontal2', .3 }, { 'ExtendVertical2', .15 }, { 'Round2', .25 }, { 'PriorityBack2', 1 } }
local function codigo(f) -- fotograma -> código de tiempo
  local b = math.floor(D.fps + .5)
  return string.format('%02d:%02d:%02d:%02d', math.floor(f / (b * 3600)), math.floor(f / (b * 60)) % 60, math.floor(f / b) % 60, f % b)
end
local function rotulo(tl, r, pista, inicio, final, letra)
  local b = math.floor(D.fps + .5)
  tl:SetCurrentTimecode(codigo(final + 60 * b))
  local t = tl:InsertFusionTitleIntoTimeline('Text+')
  if not t then return false end
  if t:GetStart() < final then tl:DeleteClips({ t }, true); return false end -- ha caído dentro del montaje: se quita y se cierra el hueco
  t:SetEnd(t:GetStart() + r.dur)
  if not t:SetPosition({ trackIndex = pista, startFrame = inicio + r.en }) then tl:DeleteClips({ t }); return false end
  local comp = t:GetFusionCompByIndex(1); local x = comp and comp:FindToolByID('TextPlus')
  if x then
    for vuelta = 1, 3 do -- el primer título del proyecto a veces no se queda con la caja a la primera
      x:SetInput('Font', letra); for _, q in ipairs(ESTILO) do x:SetInput(q[1], q[2]) end
      x:SetInput('StyledText', r.texto)
      if x:GetInput('ElementShape2') == 2 then break end
    end
  end
  t:SetName((r.texto:gsub('\n', ' '))); t:SetFades({ FadeIn = 8, FadeOut = 8 })
  return true
end

local function montar()
  local pm = resolve:GetProjectManager(); local pr = pm and pm:GetCurrentProject()
  if not pr then return decir('Abre un proyecto (o crea uno nuevo) y vuelve a lanzarlo.', true) end
  resolve:OpenPage('edit'); respiro(1)
  local vale, motivo = preparar(pr)
  if not vale then return decir(motivo, true) end
  local mp, nombre = pr:GetMediaPool(), nombreLibre(pr)
  local bin = carpeta(mp); if bin then mp:SetCurrentFolder(bin) end
  mp:ImportMedia(D.videos); respiro(1 + .25 * #D.videos)
  local tl = mp:ImportTimelineFromFile(D.otio, { timelineName = nombre, importSourceClips = true, setProjectSettings = false })
  if not tl then return decir('DaVinci no ha podido abrir el montaje. Vuelve a pulsar «Montar en DaVinci» en Beagu Studio y prueba otra vez.', true) end
  pr:SetCurrentTimeline(tl); respiro(2)
  -- las listas se guardan antes de poner transiciones: después, DaVinci las cuenta como clips
  local inicio, pistas = tl:GetStartFrame(), { tl:GetItemListInTrack('video', 1) or {}, D.v2 > 0 and tl:GetItemListInTrack('video', 2) or {} }
  if #pistas[1] ~= D.v1 or #pistas[2] ~= D.v2 then aviso('Faltan cortes: han entrado ' .. (#pistas[1] + #pistas[2]) .. ' de ' .. (D.v1 + D.v2) .. '. Mira si se han movido los vídeos de sitio.') end

  local pista = (D.v2 > 0 and 2 or 1) + 1
  if #D.rotulos > 0 then
    while tl:GetTrackCount('video') < pista do if not tl:AddTrack('video') then break end end
    local letras = fusion and fusion.FontManager and fusion.FontManager:GetFontList() or {}
    local letra, mal = letras['Bricolage Grotesque'] and 'Bricolage Grotesque' or 'Open Sans', 0
    for _, r in ipairs(D.rotulos) do if not rotulo(tl, r, pista, inicio, inicio + D.total, letra) then mal = mal + 1; tl:AddMarker(r.en, 'Red', 'Falta un rótulo', r.texto, 1) end end
    if mal > 0 then aviso('No se han podido poner ' .. mal .. ' rótulos: tienen un marcador rojo con el texto.') end
    tl:SetTrackName('video', pista, 'Rótulos')
  end
  if D.v2 > 0 then tl:SetTrackName('video', 2, 'Recursos') end

  local mal = 0
  for _, q in ipairs(D.trans) do
    local c = pistas[q.pista][q.n + 1]
    if not (c and c:AddTransition({ type = q.nombre, category = q.categoria, position = q.lado, alignment = q.sitio, duration = q.dur })) then mal = mal + 1; tl:AddMarker(q.en, 'Red', 'Falta una transición', q.nombre, 1) end
  end
  if mal > 0 then aviso('No se han podido poner ' .. mal .. ' transiciones: tienen un marcador rojo.') end
  -- un fundido de sonido muy corto en cada corte, para que no se oigan chasquidos
  local son = tl:GetItemListInTrack('audio', 1) or {}
  for i = 2, #son do if son[i]:GetStart() == son[i - 1]:GetEnd() then son[i]:AddTransition({ type = 'Cross Fade 0 dB', category = 'audio', position = 'start', alignment = 'center', duration = 4 }) end end

  for _, m in ipairs(D.marcas) do tl:AddMarker(m.en, m.color, m.nombre, m.nota, 1) end
  for _, t in ipairs(D.avisos) do aviso(t) end
  tl:SetCurrentTimecode(tl:GetStartTimecode())
  decir('Listo: «' .. nombre .. '», ' .. D.v1 .. ' cortes, ' .. D.v2 .. ' recursos, ' .. (#D.trans - mal) .. ' transiciones y ' .. #D.rotulos .. ' rótulos.', #avisos > 0)
end

local bien, error = pcall(montar)
if not bien then aviso(tostring(error)); decir('Algo ha fallado a mitad. Tu proyecto sigue igual, salvo la línea de tiempo nueva, que puedes borrar. Pásale esto a Claude:', true) end
