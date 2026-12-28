-- title: The Little Engine
-- author: Cass
-- desc: a moka pot boiling on a sunlit kitchen counter.
-- script: lua

-- The room is in daylight and the only thing moving is a pot doing its job:
-- the lid pops, a puff of steam goes up, the lid settles and pops again.
-- The wall is tiled; the sun comes through a window off to the left and lays
-- one bright patch across the tiles behind the pot and over the counter.
-- The steam rises out of the patch and into the shade, which is the only
-- reason a white plume is legible at 240x136.

local W, H = 240, 136
local SHADE  = 7   -- #257179 deep teal tiles in shadow
local SHGRT  = 15  -- #333c57 grout in shadow
local SUN    = 11  -- #73eff7 sunlit tile
local SUNGRT = 10  -- #41a6f6 grout in sunlight
local WHITE  = 12  -- #f4f4f4 counter and steam
local GREY   = 13  -- #94b0c2 shade on the counter
local SLATE  = 14  -- #566c86 contact shadow
local PINK   = 2   -- #b13e53 pot body
local CORAL  = 3   -- #ef7d57 lit facet
local PLUM   = 1   -- #5d275d shade facet
local DARK   = 0

local PX, PB = 96, 108          -- pot centre and base line
local B4 = {{0,8,2,10},{12,4,14,6},{3,11,1,9},{15,7,13,5}}
local BG = {}

local function inside_patch(y, x)
  if y < 24 or y > 96 then return false end
  local t = (y - 24) / 72
  local xl = 18 + 30 * t
  local xr = 104 + 36 * t
  return x >= xl and x < xr
end

local function build()
  for y = 0, H - 1 do
    local row = {}
    local prev, x0 = -1, 0
    for x = 0, W - 1 do
      local c
      if y < 6 then
        c = SHADE
      elseif y < 96 then
        local gx = x % 16
        local gy = (y - 6) % 15
        local grout = (gx == 0 or gy == 0)
        if inside_patch(y, x) then
          c = grout and SUNGRT or SUN
        else
          c = grout and SHGRT or SHADE
        end
      else
        c = WHITE
        if y == 96 then c = SLATE
        elseif y == 97 or y == 98 then c = GREY end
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
end

local function dith(x, y, d, c)
  if not (d > 0) then return end
  local xi, yi = math.floor(x), math.floor(y)
  if xi < 0 or yi < 0 or xi >= W or yi >= H then return end
  if B4[yi % 4 + 1][xi % 4 + 1] < d * 16 then pix(xi, yi, c) end
end

-- One facet band of a truncated cone: lit left edge, front panel, shaded
-- right edge. The Moka Express is an octagonal prism, so the edges are real.
local function band(y0, y1, hwa, hwb, cx)
  for y = y0, y1 do
    local t = (y - y0) / (y1 - y0)
    local hw = hwa + (hwb - hwa) * t
    local xl = math.floor(cx - hw + 0.5)
    local xr = math.floor(cx + hw + 0.5)
    local a = math.floor(cx - hw + 0.42 * 2 * hw)
    local b = math.floor(cx - hw + 0.80 * 2 * hw)
    if a > xl then rect(xl, y, a - xl, 1, CORAL) end
    if b > a then rect(a, y, b - a, 1, PINK) end
    if xr > b then rect(b, y, xr - b, 1, PLUM) end
  end
end

local function shadow()
  -- contact shadow under the base, then the cast shadow to the right
  rect(PX - 15, 109, 31, 1, SLATE)
  for i = 0, 46 do
    local u = i / 46
    local x = PX + 12 + i
    local yc = 110 + 4 * u
    local h = 4.5 * (1 - u) + 1.2
    local y0 = math.floor(yc - h)
    local y1 = math.floor(yc + h)
    local c = (u < 0.22) and SLATE or GREY
    rect(x, y0, 1, y1 - y0 + 1, c)
  end
end

local function handle()
  local hx, hy = PX - 13, 73
  for y = 58, 90 do
    for x = PX - 30, PX do
      local dx, dy = x - hx, y - hy
      local r2 = dx * dx + dy * dy
      if r2 >= 8.0 * 8.0 and r2 <= 12.2 * 12.2 then pix(x, y, PLUM) end
    end
  end
  for a = 0, 28 do
    local ang = math.pi + a * (1.0 / 28) * (math.pi / 2)
    local x = math.floor(hx + 12.0 * math.cos(ang) + 0.5)
    local y = math.floor(hy + 12.0 * math.sin(ang) + 0.5)
    pix(x, y, CORAL)
  end
end

local function pot(lift)
  -- handle first: the body is drawn over its right half
  handle()

  -- lower chamber: base 18 half-width, waist 12
  band(86, 108, 12, 18, PX)
  -- waist ring, flush with the silhouette
  rect(PX - 12, 84, 25, 2, DARK)
  rect(PX - 12, 84, 11, 1, CORAL)
  -- upper chamber: waist 12, shoulder 15.5
  band(56, 84, 15, 12, PX)
  -- two short glossy glints on the lit facet
  for y = 66, 71 do
    local hw = 12 + 3.5 * (84 - y) / 28
    pix(math.floor(PX - hw * 0.62), y, WHITE)
  end
  for y = 95, 100 do
    local hw = 12 + 6 * (108 - y) / 22
    pix(math.floor(PX - hw * 0.62), y, WHITE)
  end
  -- rim
  rect(PX - 17, 53, 35, 2, PINK)
  rect(PX - 17, 53, 35, 1, CORAL)

  -- spout: an upturned beak off the right shoulder
  local sp = {{48, 16, 22}, {49, 15, 24}, {50, 14, 25}, {51, 14, 25},
              {52, 14, 24}, {53, 14, 22}, {54, 14, 20}, {55, 14, 18}}
  for _, p in ipairs(sp) do
    local y, xa, xb = p[1], p[2], p[3]
    rect(PX + xa, y, xb - xa + 1, 1, (y <= 50) and CORAL or PINK)
  end

  -- lid: a shallow dome, a stem and a ball, hinged so the front edge lifts
  local ly = 52 - lift
  local dome = {{0, 15}, {1, 14}, {2, 12}, {3, 10}, {4, 7}}
  for _, d in ipairs(dome) do
    local y = ly - d[1]
    local hw = d[2]
    rect(PX - hw, y, hw, 1, PINK)
    rect(PX, y, hw, 1, PINK)
    rect(PX - hw, y, math.max(1, math.floor(hw * 0.5)), 1, CORAL)
    rect(PX + math.floor(hw * 0.72), y, math.max(1, hw - math.floor(hw * 0.72)), 1, PLUM)
  end
  rect(PX - 2, ly - 8, 4, 4, PLUM)
  elli(PX, ly - 10, 4, 4, PLUM)
  pix(PX - 2, ly - 12, CORAL)
  pix(PX - 1, ly - 13, CORAL)

  -- steam escaping under the lifted lid, at the spout corner
  if lift > 0 then
    rect(PX + 1, 53 - lift, 8, lift, WHITE)
  end
end

local function steam(t)
  local sx, sy = PX + 24, 47
  local BL = {}
  for k = 0, 14 do
    local age = (t - k * 0.4) % 6
    if age < 2.5 then
      local u = age / 2.5
      local a = math.min(1, u / 0.05) * ((1 - u) ^ 0.7)
      BL[#BL + 1] = {
        x = sx + 27 * u + 5.5 * math.sin(u * 5.0 + k * 1.7),
        y = sy - 2 - 39 * u,
        r = (3.5 + 11.0 * u) * (0.78 + 0.38 * ((k * 37) % 11) / 11),
        a = a,
      }
    end
  end
  for y = 7, 58 do
    for x = sx - 20, sx + 52 do
      local D = 0
      for i = 1, #BL do
        local b = BL[i]
        local dx = x - b.x
        local dy = y - b.y
        local q = 1 - (dx * dx + dy * dy) / (b.r * b.r)
        if q > 0 then D = D + b.a * q end
      end
      if D > 0.55 then
        pix(x, y, WHITE)
      elseif D > 0.12 then
        dith(x, y, (D - 0.12) / 0.43, WHITE)
      end
    end
  end
end

local function lidlift(t)
  local ph = (t / 0.6) % 1
  if ph < 0.18 then return 3 elseif ph < 0.34 then return 1 end
  return 0
end

function BOOT() build() end

function TIC()
  cls(SHADE)
  for y = 0, H - 1 do
    local row = BG[y + 1]
    for i = 1, #row, 3 do
      rect(row[i], y, row[i + 1] - row[i] + 1, 1, row[i + 2])
    end
  end
  local t = (time() / 1000) % 6
  shadow()
  pot(lidlift(t))
  steam(t)
end
