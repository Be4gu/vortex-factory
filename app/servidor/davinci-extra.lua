-- Lo que la pizarra añade al montaje de Beagu Studio dentro de DaVinci: rótulos, mapa y círculos (vídeos con transparencia), la música y los efectos, cada cosa en su pista.
-- Los datos van en P (davinci-monta.mjs). Todo son clips normales: el usuario los mueve, los borra o les cambia el volumen como quiera.
local function pizarra(tl, mp, bin, inicio)
  if #P.archivos == 0 then return end
  if bin then mp:SetCurrentFolder(bin) end
  mp:ImportMedia(P.archivos); respiro(1 + .1 * #P.archivos)
  local hay, dir = {}, bin or mp:GetCurrentFolder()
  for _, c in ipairs(dir:GetClipList() or {}) do local q = c:GetClipProperty(); local f = q and q['File Path']; if f and f ~= '' then hay[string.lower(f)] = c end end
  for _, p in ipairs(P.pistas) do
    if p.tipo == 'audio' then tl:AddTrack('audio', 'stereo') else tl:AddTrack('video') end
    local n, faltan, mudos, puestos = tl:GetTrackCount(p.tipo), 0, 0, {}
    tl:SetTrackName(p.tipo, n, p.nombre)
    for i, c in ipairs(p.clips) do
      local item, it = hay[string.lower(P.archivos[c.f])], nil
      if item then
        local q = { mediaPoolItem = item, mediaType = p.tipo == 'audio' and 2 or 1, trackIndex = n, recordFrame = inicio + c.en }
        if c.dur then q.startFrame = c.de; q.endFrame = c.de + c.dur end
        local r = mp:AppendToTimeline({ q }); it = r and r[1]
      end
      if it then
        puestos[i] = it
        if c.dur and it:GetDuration() ~= c.dur then it:SetEnd(it:GetStart() + c.dur) end -- según la versión, el último fotograma cuenta o no
        if c.db and not it:SetProperties({ AudioVolume = c.db }) then mudos = mudos + 1 end
        if c.entra or c.sale then it:SetFades({ FadeIn = c.entra or 0, FadeOut = c.sale or 0 }) end
      else faltan = faltan + 1; tl:AddMarker(c.en, 'Red', 'Falta: ' .. p.nombre, c.nombre or '', 1) end
    end
    -- donde la misma canción sube o baja, un fundido corto entre los dos trozos
    for i, c in ipairs(p.clips) do if c.une and puestos[i] and puestos[i - 1] then puestos[i]:AddTransition({ type = 'Cross Fade 0 dB', category = 'audio', position = 'start', alignment = 'center', duration = c.une }) end end
    if faltan > 0 then aviso('En «' .. p.nombre .. '» faltan ' .. faltan .. ' de ' .. #p.clips .. ': tienen un marcador rojo.') end
    if mudos > 0 then tl:SetTrackEnable('audio', n, false); aviso('No he podido poner el volumen en «' .. p.nombre .. '». He apagado esa pista para que no suene demasiado alta: ponle tú el volumen y enciéndela.') end
  end
end
