-- title: Snow on the Road
-- author: Cass
-- desc: a ploughed road at night between two snow banks, under one sodium lamp.
-- script: lua

-- What this is doing, and why it is not the obvious composition.
--
-- Four earlier passes put the camera *inside* the road surface and painted the
-- lamp's pool across it. All four failed for one reason: a large soft falloff
-- over open ground has no legal form in sixteen colours. As flat bands it is a
-- wedge, as a Bayer dissolve it is a halftone screen, as a closed contour it is
-- an arch or a decal. There is nothing to silhouette, and this is a silhouette
-- medium.
--
-- So the subject is inverted: the road is the *void*, a dark wedge, and the
-- snow is the mass on either side of it. Two banks of ploughed snow, ragged
-- along their tops, converging on the same vanishing point as the road. The
-- banks are what the lamp lights; the road only holds the lamp's glints in the
-- ice of its wheel tracks.

local W, H = 240, 136
local HZ = 50
local SKY = 15                -- #333c57, overcast glow of a lit town behind cloud
local TREEC = 0               -- #1a1c2c
local LAD = {0, 8, 15, 14, 13, 12}
local VPX = 146
local BG = {}
local TOP = {}                -- ragged top of the banks, per column
local TREEH = {}
local FLK = {}

-- A one-round LCG over a linear input is a lattice, not a hash: feed it
-- successive indices and the output comes back in straight diagonal rows. That
-- is how 170 flakes first fell as dotted diagonal strings. The sine hash
-- decorrelates neighbouring indices, which is the whole job.
local function hsh(x, y)
  local s = math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - math.floor(s)
end

local function roadhalf(y)
  local t = (y - HZ) / (H - 1 - HZ)
  -- ragged by a pixel or two: a perfect diagonal is a drawn line, and a drawn
  -- line at this size is a wire
  return 4 + 64 * t + 1.2 * math.sin(y * 0.83) + 0.8 * math.sin(y * 1.7)
end

-- snow, as a material: a lit face, hollows where it packs, a crest that takes
-- the light along the top edge, and the plough's cut face against the road.
-- The texture is a slow noise, not a per-pixel hash -- at this size per-pixel
-- hash on a snow bank is gravel, and a bank of gravel is a wall.
local function bank_lev(x, y, e)
  local lev = 3.0                                    -- #94b0c2 face
  -- hollows, not blobs: the noise is stretched along the bank (long in x,
  -- short in y), so the shading runs with the drift instead of beading into
  -- cobbles. Round patches on a snow bank read as stones, every time.
  local n = 0.55 * math.sin(x * 0.043 + y * 0.26 + 1.2 * math.sin(y * 0.031))
          + 0.40 * math.sin(x * 0.021 - y * 0.17 + 2.0)
  if n > 0.22 then lev = lev - 0.42 end             -- hollow in shade
  if e < 2.0 then lev = lev + 0.95                   -- crest takes the light
  elseif e < 3.2 then lev = lev + 0.40 end
  return lev
end

local function ground(x, y)
  local t = (y - HZ) / (H - 1 - HZ)
  local d = x - VPX
  local rh = roadhalf(y)

  if math.abs(d) < rh then
    -- the road: dark, two wheel tracks darker still, glint only where the lamp
    -- reaches, and broken -- a continuous 1px line is a lane marking
    -- one broad packed lane down the middle of the plough cut, ragged at its
    -- edges. Two separate wheel tracks do not survive this width -- at 12px
    -- across they read as painted lane markings, not as tracks.
    local lev = 0.0
    local packed = rh * 0.62 + 0.9 * math.sin(y * 0.37 + 0.6)
    if math.abs(d) < packed then
      lev = 1.0
      -- ice glint only where the lamp reaches, and broken: a continuous line
      -- is a marking painted on the road, not a reflection in it
      if y % 11 < 2 and hsh(math.floor(y / 11), 33) > 0.62
         and math.abs(d) < packed * 0.75 then
        lev = lev + 0.55                              -- snow rib across the lane
      end
      if t > 0.24 and x > 148 and math.abs(d) < packed * 0.8 then
        local g = (x - 148) / 92
        if hsh(math.floor(y / 4), 21) > 0.40
           and hsh(math.floor(y / 3), math.floor(x / 2)) > 0.26 then
          lev = 1.0 + 1.5 * math.min(g, 1)
        end
      end
    end
    return math.min(math.max(math.floor(lev + 0.5), 0), 5)
  end

  -- a bank: nothing above its ragged top edge
  if y < TOP[x + 1] then return nil end

  local lev = bank_lev(x, y, y - TOP[x + 1])
  local e = math.abs(d) - rh
  -- the plough leaves a lit lip of snow at the road edge: the bank does not
  -- end in shadow, it ends in the brightest few pixels of the whole picture
  -- apart from the lamp. That lip is what gives the dark road its edge.
  if e < 2.2 then
    lev = lev + 0.85
  elseif e < 3.4 then
    lev = lev - 0.35
  end
  if d > 0 then lev = lev + 0.42 else lev = lev - 0.30 end   -- the lamp is right
  -- a few crystals catching the lamp, one pixel each, only on the lit bank
  if d > 0 and hsh(math.floor(x / 3) * 7, math.floor(y / 3) * 11) > 0.965 then
    lev = lev + 1.0
  end
  return math.min(math.max(math.floor(lev + 0.5), 0), 5)
end

local function build()
  for x = 0, W - 1 do
    local h = 0
    if math.abs(x - VPX) > 11 then
      h = math.floor(7 + 4.5 * math.sin(x * 0.058 + 1.1)
                       + 2.6 * math.sin(x * 0.17)
                       + 5.0 * (hsh(math.floor(x / 6), 5) - 0.5)
                       + ((x > VPX) and 4 or -2))
      if h < 1 then h = 1 elseif h > 19 then h = 19 end
    end
    TOP[x + 1] = HZ - h + 1

    local th = 0
    if math.abs(x - VPX) > 15 then
      th = math.floor(1.2 + 2.0 * math.sin(x * 0.055 + 1.3)
                         + 1.4 * math.sin(x * 0.17)
                         + 3.0 * hsh(math.floor(x / 5), 3) - 2.4)
      if th < 0 then th = 0 elseif th > 8 then th = 8 end
    end
    TREEH[x + 1] = th
  end

  for y = 0, H - 1 do
    local row = {}
    local prev, x0 = -1, 0
    for x = 0, W - 1 do
      local c
      if y < HZ then
        if y < TOP[x + 1] then
          c = (y >= HZ - TREEH[x + 1]) and TREEC or SKY
        else
          -- the top few rows of a bank that rises above the horizon line
          local e = y - TOP[x + 1]
          local lev = 3.0
          if e < 2 then lev = 3.9 elseif e < 4 then lev = 3.4 end
          if x - VPX > 0 then lev = lev + 0.42 else lev = lev - 0.30 end
          local i = math.floor(lev + 0.5)
          if i < 0 then i = 0 elseif i > 5 then i = 5 end
          c = LAD[i + 1]
        end
      else
        local g = ground(x, y)
        c = g and LAD[g + 1] or TREEC
      end
      if c ~= prev then
        if prev >= 0 then
          row[#row + 1] = x0; row[#row + 1] = x - 1; row[#row + 1] = prev
        end
        prev, x0 = c, x
      end
    end
    row[#row + 1] = x0; row[#row + 1] = W - 1; row[#row + 1] = prev
    BG[y + 1] = row
  end

  for i = 1, 120 do
    FLK[i] = {
      x0 = hsh(i, 101) * W,
      ph0 = hsh(i, 103),
      n = (i % 4 == 0) and 1 or 2,
      amp = 2.0 + 4.0 * hsh(i, 107),
      ph = hsh(i, 109) * 6.2832,
      big = hsh(i, 113) > 0.80,
    }
  end
end

local function lamp()
  local px = 199
  rect(px, 20, 3, H - 20, TREEC)
  rect(px - 1, 20, 1, H - 20, SKY)
  rect(px - 6, 16, 8, 4, TREEC)
  rect(px - 17, 11, 14, 7, TREEC)
  rect(px - 17, 18, 14, 1, 4)
  rect(px - 14, 19, 8, 2, 3)
  rect(px - 12, 19, 4, 1, 4)
  rect(px - 11, 19, 2, 1, 12)
end

-- Roadside markers: the scale cue the composition was missing. Two on the
-- left bank, receding, plus the near one close enough to read as a bollard.
-- Without something at a known height, two banks and a ribbon have no size.
local function markers()
  local M = {{24, 118, 5, 18}, {76, 96, 4, 12}, {104, 84, 3, 9}}
  for _, m in ipairs(M) do
    local x, y, w, h = m[1], m[2], m[3], m[4]
    rect(x, y, w, h, TREEC)                       -- the post: a dark silhouette
    rect(x, y, 1, h, 8)                           -- its lit left edge
    rect(x - 1, y - 2, w + 2, 2, 13)              -- snow cap
    if h > 12 then rect(x - 1, y + h, w + 2, 2, 14) end   -- drift at its foot
  end
end

local function snow()
  local t = (time() / 1000) % 6
  for i = 1, #FLK do
    local f = FLK[i]
    local y = 26 + ((f.ph0 * 110 + (110 * f.n / 6) * t) % 110)
    local x = (f.x0 + f.amp * math.sin(1.0472 * t + f.ph)) % W
    x, y = math.floor(x), math.floor(y)
    local c = 13
    if x > 160 and x < 208 and y > 18 and y < 92 then c = 12 end   -- inside the light
    pix(x, y, c)
    if f.big then pix(x + 1, y, c) end
  end
end

function BOOT() build() end

function TIC()
  cls(SKY)
  for y = 0, H - 1 do
    local row = BG[y + 1]
    for i = 1, #row, 3 do
      rect(row[i], y, row[i + 1] - row[i] + 1, 1, row[i + 2])
    end
  end
  lamp()
  markers()
  snow()
end
