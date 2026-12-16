-- Preserve decoded animation frames while serving immutable artwork through the media CDN.
-- Exact source URL, frame-count and type guards preserve staff edits; independent links stay unchanged.

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["-0ZTXov2vgoxVzeseYv0u",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWUscFXvszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["-1nJmI2JMe_sDsyh_q-ro",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_A_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy1CJWDukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["-2GXSJB9dyMtJLEs8BEx7",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_loop_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjRn81s4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["-3KQxB2cGPotUiyog7Ds1",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpo83UIgbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75"],
  ["-BctiSh25x2Gu_Jy1YxGY",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCkdc4d26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["-CbYdHaTNtV7_wpwMYCLh",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ19wYUC6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["-F6yEIInpPcz0RAq89H9w",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_A_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmKn9rwHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["-HayGcXm_avWhsjcUgRrP",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeJtQsMyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["-R8Z5NQX8Ea8qYQogpKj5",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_blue_appear.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtkAsCgUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["-WW5ewUx9yxpFYqqeskma",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_A_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6q0OJSDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["-Y6_QRb_vcBHeLVK8GZp3",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPsTG8kpKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["-_fu0Q9RRYpptqacazz5p",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_dust_trail_large_light_brown.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2p5z9onMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["-a9MQhzF4KlgDGsQA0wRu",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_C_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCel5WX26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["-ajVOe6qB5ewnakJTCbeW",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2H4L1aRnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b"],
  ["-bJ4EslYcysNUOhP1MxjG",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXC0DVMqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["-clwsvif89t9Vk8-xD0ZG",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0lBGAbgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["-kjDfVsfIP41pcu7bT3zo",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzOcu5AemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["-mmsHNvpq1Hu2h2K0D-ol",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy22lAC7ukVH2MI5Lo4ehEfAXvZdcmtWqPg7r"],
  ["-ojVs2Nf5rN7skpxvjW2k",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_C_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAVvL98pKeUGyX2kj6u45AOQiSa1zYH0mqZo"],
  ["-otsVmt-1x_adGkKn3Pt3",4,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/dust3.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJD8RprjzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["-tK-caw7G8ksLPwC3EHZ4",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_impact_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6rEssuDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["00Gt-pLYckOSG05GJOupX",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjWpU164XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["00Wxle3ZmcaEx29D_CSGt",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJASGqXBoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["07NbzRQizyDSK_Bq5VWaC",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_C_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYsqVVsOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["0BuIBLnz9VMofsY5CZ10P",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2na3mgukVH2MI5Lo4ehEfAXvZdcmtWqPg7r"],
  ["0CssZHn5NSU233WH0p8uq",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOjCHpmVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["0D1HJmYlI-DjRW32GXj-v",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJApbpctoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["0F7y9QTLNdIV561d57r3-",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJakMnx6YYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["0HZGIYI6nAFOAylASZEEh",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEdxA1OLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["0JTR_qZKVuFL9kW5HKHYh",26,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_electricity_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy8cmWmukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["0PWbSSF2hM5siBrskLRsN",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIfX3eqxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["0QWHMGhiR_eWdCmeS4G_E",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFqwgKwG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["0VwR-hIwkZy8TUz3RBlmj",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuohgVqCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["0Yxsk9d-GFvqUju5bePLF",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn6jq6HmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["0YzsdrcTAO4l7rGmbXxjF",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpoAeTfnbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75"],
  ["0ZK_0EviAVia7I05aD2b_",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXnRGXhqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["0_smFwY84Y9Vyj6N3V-hE",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlj7kXUrWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["0e8PE94Yf2n3W2N63USrI",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrCTLGchuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["0gB8UytADVvF9EYpAYXNw",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_C_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXRGW0hqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["0juaCOCnlPqtNewT1dxZ5",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHKCghzQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["0o2W15_W3xmx0yPdoujsN",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3ddblT8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["0r5nX5D4KaSuPGBu_sGS9",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2pHXx4nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["0r82v7zpr1DrgyGPnUbYY",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ064dI1grYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["0r8S8HhMGO7ENl4oIbwgd",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIgdZMPxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["0uqHL2MYkHpnG9SVp7I_V",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_explosion_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQhcolwjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["1-flYTiwFxa0RGHn_No6C",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUWstUywILCIhwPniJ69VxpvAbTDWkOyGzS8r"],
  ["10--OX-WdCC1OUKnDAZIa",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_boost_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhULgcglMfUBdnwAX5LTajlNc4mrgzi0RJtqp"],
  ["13N05LvYAVQbrvXP7D5tv",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeChWK1RyV3OvUJQExAi0bGoIZDF74LqSnHRd"],
  ["19Xfz-koa8s8rKLFdSoQG",21,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbZ8qs1ZAtYUndMi56GkX19q0A4PzyeIloBrE"],
  ["1A1bUiNsVlGIZGo5KPQMh",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtfwXgRUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["1BJVfErq-LvgauLf2-2Eg",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvyhpwGEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["1GLc-_xJnehblWEIkItI_",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxoOtXuWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["1HQecvAYR-TkK11ELt7HM",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQv28QMmojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["1HomMfeItpFKfnxTLrx-5",29,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_D_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuU3DfCemvaQu94EYJs8HpxVzofny6iPtbgC"],
  ["1L54MbHDoPux_W2A-pQGY",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_start_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmz1xpVHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["1Lw4GI9668WXvrj172CQw",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_C_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpoGQ21CbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75"],
  ["1Naobb3eptXj4ghwGI4oq",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_explosion_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6ehQfewDfT5pyNCaUruzhPtAJqb8Kj9mc1nl"],
  ["1Uai2c8N36fjqXW3ZVlgl",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ02jLuRgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["1VbnzVqT9CFtqlXDMutw3",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMeQdiDtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["1_maALCI7TRoiogrDsmXd",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_electric_burst_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCCAkZ826OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["1_ov20aAu-JjlFmAXarIM",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_C_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1r7GjA6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["1_qmznSVjd8vu7pHhV9zM",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJC1NDiT26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["1uq87MxvOK57UiKoWzpVX",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZiv1nhaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["1xOfx1HbDuQ99cd-siC46",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcPLhfSnxBpQqGNDcTHbLmYz8uXAl3oa54tiI"],
  ["20gn9cVWq4TLlh_VN5S0b",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2C8do3ukVH2MI5Lo4ehEfAXvZdcmtWqPg7r"],
  ["26SqkMiEr3YEJmiWFqGHa",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_loop_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJppFDcRbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["26U9IGiHGiDCqMozz6vFx",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuwzWSnCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["29fr9-dGa3eozHv8bR_GX",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ25lsIJnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["2B5OHkfwDadH9UDmi8kNl",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgtZwzEcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["2FzLhSmuR_AJC2KVQh1Ih",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpoeOwBbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["2Gil-d0-7Jm_VhR9ifhZ3",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOsJAdZVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["2MSt8jpVJIpDhy_fhldZd",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoYkNo3YZ9MPZpHJ7VliuEWDfATdxhv62SXnm"],
  ["2N3GbHMpQIHdbQ0o5uh_I",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQhXv7OmojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["2NOvbYUG-uKtU52qYCBat",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqyMc3TdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["2OTSlt67ZBBVuNukboR92",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_loop_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg9L3lhcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["2UBD0jsYTQQEKudnCnFeb",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_loop_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuYhmMOCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["2aWGlrFLvcF3w27kiEjaE",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HIiI7tnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b"],
  ["2cCh94-tnnPwAtay9vC99",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ11Udza6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["2dhaZ4oAXxwtTbdaUX2pC",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_yellow_loop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAHhLSPoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["2iiFi0-2mMSuvxXleQ-91",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUQMaP3ILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["2rwvJJ8VbF_g8_-DiqPdu",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnvUpBwmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["2sVgAO8_6JQIOpkSrD1ut",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4HfJpJlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["2z-AvRrxIR0lbTvCWCQiN",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVTr38yF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["30GwRt818WoIhV_C1ffGZ",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_electric_burst_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2VDd65nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["30ScqLHOkHV-TEAEB8Oo9",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/water4.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMtqCJBrWYxAsuC7ofQn9pM45OD0ERqkdBXJ"],
  ["36Y6Ogo3OFds2mWF1pZaA",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzIFqSMemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["36ascdA7XvyEy7oF8l0mF",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/explosion1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWDgDfYvszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["3Ao0uBxJH-8HgxHpqc_St",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_start_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJV1extxF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["3K1Vlz7u58cl0Z6l1Vbhv",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAMbqM2oZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["3Kg0ECFvql_-LtxrfCkV1",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4PcMkSlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["3L-Efycm7iJBktjZA6mvu",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw7qrtD4T2j854CWbaITZyegfXimvd7s16cO0"],
  ["3LpjQsgZrUcEKC-3OTuZw",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCrd4v26OYrIJuNP1pvSyz29edFtKbngjRcAm"],
  ["3OoTF435dC3hkrAHFv5ZY",52,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_magic_swirl_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6tL22eDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["3QlPrKosmpHhSY0Fu67aU",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/heal1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUSn51dILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["3U-i518xuF0ESFhPWDg4_",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDyutvRxzEwoh0WXMnscL279N8ayVQUCbRzS3"],
  ["3UCxv2ItZ8PzVbl8IVotD",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnkDqF5mojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["3fC6rHZ93Xh9GGBBf8Lz4",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_explosion_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz5LnSmemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["3iwI4A4wVd9Q9aELA5EVO",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhAqKasMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["3pVpnR4imS8uP37tLHsi1",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn1bJUFmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["3rd2PN5aR40A4a3-3CCxL",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8P0tipkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["3uhOa_CEn_fDCH7Wjg-kf",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJALiwYxoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["447fKbTUepDbjNuyklUUE",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJW8g78Gvszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["49cK-qktdUeXdRvtK3Btd",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_green_loop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJueldzLCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["4BLSZ0CtCQfTtOvckC-Zx",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_stop_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8bcaqIkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["4FZ0Kt5WNkC8zyrBeouoi",52,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_magic_swirl_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyQUShwukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["4OZwvm10pUqyXLZXl8IA-",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCHT5KByV3OvUJQExAi0bGoIZDF74LqSnHRd"],
  ["4RdCsnBKb-s12sflMSDNJ",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnvrvUWmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["4RiemwX8-0_LDUfGNMUXo",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFyH3hkG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["4SD-4djqMnThrabl9nrsI",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2vh4mYnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["4SWdG6zYdlDYs3-S7TRD2",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1228396bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["4Zxb60ShgGoWrcTPQT5h0",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOjUepiVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["4a2o2DVZBPNi4qWWPWY7U",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCgOYu026OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["4e6d1toP-bm9OAHRsPy1D",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDI3RMazEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["4f960QR8s0ueRcQVw2945",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJysNd6fukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["4fHEJ76HpyeAa_2Jda0oz",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu8b5yWCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["4hId-bxrHJgk3xHxsmaXI",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/water2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2zG38onMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["4kOZCSW4Spt2AomfG00up",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEwo2G5LfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["4l92gml2Va-E0lUOcRZvE",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_small_gray.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAs1mKLoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["4nNyh2K7VmBUzNNu85wkM",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFlcnDKG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["4q7ajy5kqe5Xw3HmYI7PE",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRWDTaS0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["4rFCNi9J0oKTOpzk86U0b",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_yellow_loop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7dpSZJjXKPBOUWGyFuM4DlL1v5HNTZhkte0z"],
  ["4ryqDpdbSBMdJEg3w015O",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_D_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4ACAfQlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["4sqxysRSdAlGzbZGwS1cN",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYEzI35OMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["4w7tjX6cSoV7AX87NooKr",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJobY2TfZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["4waOG-U5oTucaXfaNx2jC",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdx8QomP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["4xPrKk3X2fTTcJvt3WJnC",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYiioeZOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["4zq3GMH6fvxqIV1xEBAJE",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoYkksQoZ9MPZpHJ7VliuEWDfATdxhv62SXnm"],
  ["50EXzNt3dUdcTzSnsr_QZ",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYjq8C8OMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["58tSE5Xd92U2iXaF3UqkW",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_C_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoYGxqVoZ9MPZpHJ7VliuEWDfATdxhv62SXnm"],
  ["5AYTQ6Cs-ws9SEp5Tzr--",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_C_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3USvGk8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["5CurrIzCgqaBUpVbgtM08",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDVF6BbzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["5D1XkRrR4IZXSKQUjzdIV",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8hsgWBkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["5FjnKxxR_cz63Ucx9ebt1",35,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_cure_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSLbRSu3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["5GsJwqrHhsQCrwLPTFuaS",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_C_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2uXuDtnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["5JUTBP0x35XCKggaTxyjf",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8aOb9Xkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["5Kn-e18_VAeHmwir9eGC7",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/slash1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzFapruemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["5Kosa8pmb0zs0xQHg4LlG",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_C_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaUh7GpYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["5MoV7mAKsQK5Iut674X1i",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaK2hgHYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["5U0bvrXDQ_hcDsW3BPuUa",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/earth2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJml9G2yHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["5YKESlqlin4_-2MU58f3k",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIvd4bM5xfOewksxBoS1HQCihpL7c42Ky9uUF"],
  ["5bqJcr-UBdoc1RngbToyJ",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZOcUKUDaYQrBIUTu69nkMxWmS4ah0O7LVCp8"],
  ["5cfYIqqxPHLwlJIrcL-mA",26,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_electricity_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCrHPVa26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["5dmE3LMqszu-nW2bAuR7G",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpn3XUIbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["5eEhlWTiAa5fPN3igAnk8",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_C_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEGV51CLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["5k624vwdV6oH_ydUy36YP",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_C_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQE0LGumojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["5lkxNZS9ZudzPGOU20YNL",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtg24yqUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["5pD5xw7mSkMijW7S8aXE_",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_B_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMVBYVrtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["5sI5WP3luGsLkgjlklCXR",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1SJKlF6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["650kw-Ho1CXYfDHSor3C3",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_yellow_appear.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCsi9wl26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["65lkUaRzeG-emmbbkgZBo",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_B_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgEQTaJcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["6B_tYbUOECJDL5L02d8NV",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuY4k2CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8bI"],
  ["6EfVXGggpqtS1UtH9nSlN",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw7pdsPBT2j854CWbaITZyegfXimvd7s16cO0"],
  ["6IiNi4ODLSQudzF9s9HJp",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_blue_loop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxKh986WZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["6K-h5tL4Hc2IBubhKqmz0",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6euJ57IDfT5pyNCaUruzhPtAJqb8Kj9mc1nl"],
  ["6L9nVjCTD0I2elqu5P5qL",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnh8baBmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["6LnXwZxMB7mbOfUE36dXt",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_D_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJT0FMlZ5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["6R5ojFnm_2y_IAS2Z9XwW",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_power_up_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIr9uVbxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["6WcAvnYkimCf2KZE_CYw0",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgNpE3CcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["6XXAZCETkgEnTocHXqTxQ",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impact2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ39K4rVa8pYHJX5rdkUTfOKtvu2eGIELmSWqB"],
  ["6Yl_2r9kTl4soSFrHHnzT",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxEiB1t7WZsq9k0Von5rUfP6OgQ2TyptCKHS4"],
  ["6cyzTyOEkvGTpvyLUbhnz",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5nOuAH797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["6exYYP8VxcnI2cxxDouH2",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPNEnFtpKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["6k1lEak0Wh1uTXrBJ2wBK",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMEWc0hrWYxAsuC7ofQn9pM45OD0ERqkdBXJ"],
  ["6kT6cuXzAmpsWL1pVezzd",21,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgD1lercU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["6lkDh-XZFKN3AahjmwVPS",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_C_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJei1vDUyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["6m5ppUBq1u1ZV-TuAfDc3",35,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_cure_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMDFOT7tsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["6mYCgDdL2QqpKAT7dhcnD",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/heal4.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrGcupAhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["6oXm1bbb_WxIsfT4SLn5O",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_orange_appear.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlMRGWHjhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
  ["6ouIsT2tZkX9L1HqkkCxU",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_white_loop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAYRTIbpKeUGyX2kj6u45AOQiSa1zYH0mqZo"],
  ["6rsvNRm3muf9KZiJJhXUN",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUja8AHILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["6rtTpv_QMpkGKtmZLyjbi",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUWLrGWUILCIhwPniJ69VxpvAbTDWkOyGzS8r"],
  ["6w9I8KS3dteenOF_buguj",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu5gHPgCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["72fLOE-m2zreTKsuEgpID",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZBGCtraYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["72gv-DfqnCGy3W2afH32K",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzO2RCVemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["73KLFe1ASTJ-eRlo7KnuN",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJukA28ICyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["73S328Ln_Yf-Sf27h03S4",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_C_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJny7ZnimojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["73X_aJ-quhYUu9z3qasW-",29,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_D_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUisgTiMfUBdnwAX5LTajlNc4mrgzi0RJtqp"],
  ["770egMqV-Gzkw-1fpT1fW",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ39eSrgv8pYHJX5rdkUTfOKtvu2eGIELmSWqB"],
  ["7FDLQpFd04Aw6bMsGP2Sh",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_violet_pop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEJfAtYvLfKL5D7TAFe29bymSaPCIQ846MdzG"],
  ["7G6r-SIB1oe4j3HrqYlNU",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRcCCMHk0udmODoNtpa0FMcwI4k2Eq7nJhyvj"],
  ["7Ia6vJspr5ox9d7-8RQ1Y",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_start_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJutjQ8aCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["7NMGNTVoWpU2Q_GIyOanh",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_bite_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ17DFjg6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["7PaXMHHpf_uVQgScpKzYG",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_magic_spawn_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaIMwe9YYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["7VndhJzOkOTGa_68xVuuW",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSGm70L3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["7YJMnqpPg6T7nLjlw4IqX",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOO973UVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["7ZyFqff-7sYKuVrkAalrA",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_C_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuoo4ieCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["7ddeW_mOKFEOrMFtk-J_x",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2Hr9bxMnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b"],
  ["7htdpcs4KC6KKw3BIk_im",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_power_up_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWzBMMfvszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["7it1GzwogA-UDZWvkUgAn",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_C_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaV8R4rEYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQ"],
  ["7kAti9e1lYfk2ENYXjGZM",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_dust_trail_small_gray.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEd6l5ELfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["7kvW6h24kIDEZdr63DEX3",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTXXPEAn5IU29dZYJPoOKSh5vmlqatMub3Eig"],
  ["7y_6v9lYfc1cJHzBgbaPV",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2VckWJnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["82n7sTS32fJt8Rm6hLLj3",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_C_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUKoBZxILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["83C8100ryLBGhXVcfRZag",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJI772tsxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["87VRAHv-Vfsb32qld5wFE",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJq8wMwCdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["89gONBmKS2PH_8MvAfOCX",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/hourglass.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdvDrlaP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["8CyW5V6RKsP6T4oGONxzv",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0kxqBhG2iOewJtjGzvNcmEX3TBnoSfMDZPH"],
  ["8Dm1iPbIFhmHl8SKGFI4Y",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_electric_burst_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8BnmFnpkkp45TvAnoIBa0rtCf1lbyXYjVKQ2"],
  ["8E4ZkJPhLI9vn-TDPOcaY",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6piViNDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["8GyMap4TBfXQIn1WVU3dq",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIUOOwixfOewksxBoS1HQCihpL7c42Ky9uUFv"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["8PX-cWHy3P_LkIbj91M1c",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_magic_spawn_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdNaVDXP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["8U_SPMay7_MxjDcL-4HEr",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_large_rainbow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaF1TZ0YYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["8Wc_WXn1wQqFNK_CyZ9D_",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGCYGHpRfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["8X24kj54uFe1_KneW5Ac7",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_small_brown.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxEvQTCmWZsq9k0Von5rUfP6OgQ2TyptCKHS4"],
  ["8XouIshDTZ02wjI2x87Jp",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtu40jBUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["8b-OuLcQ-mnP6TVUpsPHD",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJC66NGB26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["8bEIX5CwwFdDAZF0WbLCH",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6WUSK1DfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["8bqIFxYP0X5CICw7cPWIY",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxhSqosWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["8cqbL1LtCQanBpVGgnnD0",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzi9kdremvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["8eX53Y0IPtkwrZQehUQ30",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_power_up_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuA8It6CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["8elg5Lr_G6nakJjRAdLtm",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6dEctHDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["8fOjP1x5FQIbNSeiRKKzi",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_stop_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJv6hOhwEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["8iWHrjd2UwRLSNnKJ3fG7",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_impact_hit_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJndAIg0mojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["8m8ruaxYh0f_-K9Quft_l",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHFF8JaQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["8nsBe4SlPY6m1IxwtI5Zi",26,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_electricity_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGDmEO2RfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["8oib3mLO-mo8zkyQzPhmj",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHJpFjCQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["8qaWucWHQOrRK8GYAvWyl",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_power_up_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJr2LNu9huJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["8wGU8agc6gtwM7bj8sVFm",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJubQncxCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["93l_UFKyVUEvIv7Geuy34",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_explosion_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnEA5CumojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["95Gr4FBoqbGqlHJ9nts_U",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTXOuhPw5IU29dZYJPoOKSh5vmlqatMub3Eig"],
  ["9A8F932PwPL1fO6dfLYqS",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeiGRdhyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["9C5rqkoKPcz_PCNG3Gulh",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeEuXzUyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["9DAFh2rEkrILtgtnSjuvT",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOTuflmVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["9GaNjNRQuS2JaDBOMCzpZ",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEJNzG9ELfKL5D7TAFe29bymSaPCIQ846MdzG"],
  ["9H0lBh_PK0uHkdGSUgHwt",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJl6yi5JrWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["9HTPAXhaCggkDoI1KYxm0",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_C_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJX8YtKUqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["9IqS8hOvgBaBShGJMD3ZV",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_warp_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeTNNfeyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["9NY89WSc7FW9TpshHBc9k",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTJgY4o5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["9NvOqRC5n8P-sP4RSSB8Q",52,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_magic_swirl_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdlXuKUP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["9SWo8Jd291nd8t8svDStk",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeiXhg0yV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["9ZM3Eeg8HPPJeQS3gqkvt",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunN2cQCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["9_SK1tetsOtLE_MoU8S9V",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_warp_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnMNNBlmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["9_cyb-wLxSYQA_jMaNtwR",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhGfUoGMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["9eUDisQaDrO6IeyBo_Oit",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMILkWbgtsO4cexqW2RDgkE3zZbNXSFGitmna"],
  ["9jAfbApbn-YoO60SBK5F-",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7FmeLkXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["9l6Ayad7Gy9selyTJw6-a",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ66t8JVDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["9qTkBLCpG1lP18qfZ2D6i",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_B_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtxErfk0UYJDfpFXWm3nrcPluEtIZqyLkaSV1"],
  ["9yRw_-iUqmynpIldBJsmg",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_splatter_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAYJyUapKeUGyX2kj6u45AOQiSa1zYH0mqZo"],
  ["9ySn6-y5ZxiEZi7c_n1eU",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1WWRPV6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["A2V7hCn2N8E4q2ShVJTJM",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_C_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw7pYZU5T2j854CWbaITZyegfXimvd7s16cO0"],
  ["A8HZchj2MSxV_X71oRovj",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/wind4.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEJ5DwyOLfKL5D7TAFe29bymSaPCIQ846MdzG"],
  ["AAzANgoOVm2wT9SO4FaIK",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7w8m4AXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["ABcSH0Tldy8CGiUYFvaiY",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjLkv6j4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["AC0gAL1QsHyL96YfYNzel",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOHWcAVHevxIThUauQkGJEBY3D2cPqy8f5spz"],
  ["AFLlulJP6c5kZ2Ye-kD8n",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_impact_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1GsUuE6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["AH23iu1anj1cqGXFodeWF",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_C_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAwYv2DoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["AIIATnrthMdtV684yikj2",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0l3zpUgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["AKaLXY1K2iGmaodRFO74P",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHVbhOcQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["ALDNBFdPmQAXlVkDz0er9",26,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_electricity_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEJ5joS7LfKL5D7TAFe29bymSaPCIQ846MdzG"],
  ["AO5aZLgBsgIMMr9oh5YG0",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_power_up_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDbVQv1zEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["AQrO9ZI57DHDxRNuBQbtg",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_impact_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6cdbRDfT5pyNCaUruzhPtAJqb8Kj9mc1nlHs"],
  ["AfKQyDqE5zUF55usRwRwK",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyNEwaCukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["AmjcUayyNU7eVJ4Esg4dZ",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqtZMIYdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["Aml5PTjPgCnPecTShCoHY",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ49ETqwlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["AneKRv0Ny1NNGLYHcI0gM",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtHmx31UYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["Aq0zSVcIqfGdm15mlQPoi",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZ55qxKaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["AqBruD2YZwtoi-RUD_6uy",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg2m82ZcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["Armfa5HfcyWxVAv_iBXLd",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_magic_spawn_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvjwY7cEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["AyVrXySUrVGI0MVBcv98d",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw7o7yXjT2j854CWbaITZyegfXimvd7s16cO0"],
  ["AyW3Jt50qta37OGDpqUX6",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvIiXhXEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["B05sYDN-oD9-FK-KPOPcP",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJR8TCGI0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["B21thPR0iEScg8WDRqmCI",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_C_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmsEsYYHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["B2koLJXo7S1xFgCTTlhxV",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFbPp28G2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["B5tdKMx9BkGuqkRbpaopl",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJykWcEBukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["BDm5zajyWlq13KWiZxPUL",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2REVrKnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["BJAdJWmPdFVWXoSZMU268",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_D_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXyVFH3qIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["BNxJy5wMHOcLoBC_QtcKw",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_loop_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEsQkIRLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["BO5IsHYgogOhCmoRj5ydN",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJE8rBynLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["BOOij3f3X_rUcamiHcYt6",26,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_electricity_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZniWwaYQrBIUTu69nkMxWmS4ah0O7LVCp8bz"],
  ["BOSxHB6JYyMPhindYuaZf",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_start_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJd8us5xP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["BOrFCS2xj-5n_mjYyV7Xb",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2TDLiJnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["BTcBcP0RCrXxQ0pAoVVAA",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_C_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH4LLcCJQvYURJhgs76VZtf9wxpMa13Cq0iOn"],
  ["BmodnYp7w66_WUwv0IrvC",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbZVbLK9AtYUndMi56GkX19q0A4PzyeIloBrE"],
  ["BmsrWq-EtRnHXNNMUwPb9",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDyjoVn7zEwoh0WXMnscL279N8ayVQUCbRzS3"],
  ["BpwAV_Agt41O3kONZD91Q",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrfNAdehuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["BtC6oTLsbgjHto0MR30Lt",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJM4fp1qtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["C-mN_x1qDXS2B1WJdMJxy",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_D_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ39DplEY8pYHJX5rdkUTfOKtvu2eGIELmSWqB"],
  ["C2f1JS_6j0fCe636H65RD",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0KK2mwG2iOewJtjGzvNcmEX3TBnoSfMDZPH"],
  ["C5Bss5Enezvc_th0wtiiC",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_D_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0YhtjNgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["C7_8z8KkBdPTWm6JaAduW",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_dust_trail_small_light_brown.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhULrnZ4MfUBdnwAX5LTajlNc4mrgzi0RJtqp"],
  ["C8BcHqNUtW-oIYuvtOt7l",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_warp_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwEFqt8T2j854CWbaITZyegfXimvd7s16cO0h"],
  ["CAESo3bLP6y6pdQjOB3XD",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJq76jCpdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["CAKC--vtChLX0lp0vpGFl",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_impact_hit_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjLOlzj4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["CBdAJCJ1qmDWcWTAwMela",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_C_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEk1vGHLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["CH4uRc1lo0p60MmkmK6N2",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRcyuGb80udmODoNtpa0FMcwI4k2Eq7nJhyvj"],
  ["CNIoV_yrMnxbxZnMG8D_P",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_bite_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMKWmUXtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["CNa_2z5ba57pnfhsDTHEz",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnXGSC6mojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["CP-_Q0FYT9F-xRSPHWO2C",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/arrow2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ20hvSjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["CQk7pefxYSPnxNdljs0rN",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/rising_smoke.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSoHcd63jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["CUHfce77PuUDm_RTaBPI9",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_splatter_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrqWLyNhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["CXzaWyFJdYvBnYYXj8SIg",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_B_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRFwBhe0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["C__mkVZIbJzxXcE04fUhm",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ489pNSlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["CeUiXE1Q6e2Q3xK0hvYA4",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5iO9XS797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["Ceo4dEys-92Mj70YCbHzw",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_power_up_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdCB559P62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["Ciu6Xrxn2wK6Twa6j3GYG",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg3eW5IXcU9cpECTimBdjaqbNn7vQsxGR1wLk"],
  ["CkitnsWrjSnK69m_oUpdA",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeF3ngwyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["CpZsEz16yfk1-cCIiGJf9",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzQiZSemvaQu94EYJs8HpxVzofny6iPtbgCZG"],
  ["Cr9s1Rahg84qng1BazKAz",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmlvX7a26OYrIJuNP1pvSyz29edFtKbngjRc"],
  ["CrT67APkbuJStUC702rkl",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_skull_puff_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg0URsqcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["D-S7V5CWvWJEMmRkz1uRc",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/lightning3.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWFiVRrvszvj71yaSYC0MDOmbko5q9JAGuLHf"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["D-ogmQceOUbTdwXopFsX0",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjQtO0r4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["D76ABQSD5zTvR0LWQVKSC",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/ice1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJt3E13cUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["DF4m2gRtxvuparqcFePMB",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_start_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlQHnmUrWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["DFlTOZ-fWcH5-89UTQaZq",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_white_appear.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZKZiDNaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["DFtnyCV6QqmG0dAB7QGPw",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_orange_pop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjuaMm74XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["DMFGWvLVmaQSIkLWkJmuV",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTMk4km5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["DRBRMc0N1_AwhkzbUkl9x",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_boost_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXN20eAqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["DXlkiuwK01REo5uP_YJ5J",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impact7.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0DQ1RsG2iOewJtjGzvNcmEX3TBnoSfMDZPH"],
  ["DcTQbI9toBoJobf8NxzQM",35,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_cure_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz1Tl2BemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["DfA_mReHge-dsN5D3beDM",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_explosion_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWTcV5vszvj71yaSYC0MDOmbko5q9JAGuLHf8"],
  ["DfbQi5WalFb25a0bsDDtX",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_violet_appear.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMZEETgtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["DhGSKeAKNkr3O8oVdpTgr",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_explosion_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVbKRhCF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["DroEx3kkpj9hOZZZZQ1Xg",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQllnceHjhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
  ["E-y7YuC3z53PoSSkcIh0-",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJX1h1uQqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["E4eBCFZbBD_bnUUvxmBuj",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJV0LQoLF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["E77CnNUWHspz-Shmpnoxe",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuZZwkwCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["E7dc_ZX9u3ctSWE_nzcoj",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGK6dUvRfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["EEeT7lmyts9dFRtDyh4dt",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_C_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDbvfbpzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["EJ43Q0tsKHSw1XVh4fGj0",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn5YxyimojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["EJe7MmSbwdxzKmyAKfHNZ",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMiQjdntsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["EJtLQbxUmTe7bJ6fsff91",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_C_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzkWGKmemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["EP7z0TvjlTWDrUw1hxGun",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_D_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcGm9TFSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["EQytuRSlh7hNBgmK7Sek4",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjh4vrWHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["EbxdSdCCF89gqDr31Fuqf",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_C_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrtm1y1huJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["EjwNiTTBglNNOLSAeOtSy",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_dust_trail_small_dark_brown.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu5txQECyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["Ek2RQoC6UhJwaUbZLqKuA",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fire4.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5Wfndw797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["EmO_gq5HIG-wxi8EGzHxK",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHUqyRjQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["EoToAlBBVEwc0dqXEzx7l",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_skull_puff_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJckT4uUSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["EqjQTF7Iwy_VKEnMXy11u",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_blue_appear.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcHEXjZSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["ErEJ_kTPa3HKfpbWN5YQk",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSvRkCE3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["ErFTn34TwZiiju5LJp6d1",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYsBPo3OMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["ErYNCYw_1_rvJ6_hyyGT0",26,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_electricity_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJD4YwT4zEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["ExVoglHLRtbzlENnIKTtf",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_bite_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHZyVoQvYURJhgs76VZtf9wxpMa13Cq0iOnrA"],
  ["F1ZLzxRVxKw2crTFu57yQ",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3Wbxy8pYHJX5rdkUTfOKtvu2eGIELmSWqBxy"],
  ["F1kVjQ9p3KlB_Bo-6rGch",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_start_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjKYGmH4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["F2B6FkyedvXWS27lZS9fi",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_impact_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJun2SozkCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8"],
  ["F37V6Okl56SGYGgHmHNgV",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz4z3aOemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["F3g5LS_KPev6f8j30YLwr",35,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_cure_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvfA8fCAEmSnXwslYEpV1yOeNL8gMtqhjPdf3"],
  ["F43kZn2dlxtGafOpe_YOR",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_yellow_appear.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEZhuKnLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["F48r3hjQLRcDnANb6qVeb",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_electric_burst_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJo9hPBdZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["F8sqhxNZWak-3W3u7SDeA",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2gZ36gnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["FA-cclx-xW6bb9Goyj7Q7",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_impact_hit_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJekZfiwyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["FArdFtM7vc4xvgxhF3G84",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qXJqrT797jl4ubX8xrRqTZasyMp2WA5eLGU"],
  ["FGzOWRhz-JoYikRjhdQsZ",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ39QfPMc8pYHJX5rdkUTfOKtvu2eGIELmSWqB"],
  ["FIy_3QHW-BMq5oz6WKrUe",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_warp_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJANcxvsoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["FKDg23QqljKg5SD4rKp6q",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_D_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzC6tsHemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["FMN8GEYhsyw-N9awRI9nm",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOGS2kmhVHevxIThUauQkGJEBY3D2cPqy8f5s"],
  ["FOKYMpocMRRRr-H4F29CJ",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1E1cCG6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["FdW-BbhZJjZQvzmsuyYvh",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbgTH2CAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["FfPXoiVdqp6BBJD8ISaRk",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVRBwPSmF2veAXohUuE59nTQHRJIYjtiG18aF"],
  ["FfTKNgyf_FstoW06z5Bp6",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_stop_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyvGbMXukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["FfV28l2cKsC6c8rd7mFfR",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQq1k0AjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["Fiy0KNxtTl7Q_Ejk2QJV6",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJX7bcRcqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["FmRh_c5rsK1FpOgGvU3N2",29,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_D_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjInSIUHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["FnC7Yp5BxcwDLdFJLK6gR",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxdbspKWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["FrZHXCjm3a91VyDjQATp5",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqmO32CdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["FrvEPRHJ4OI9uCSu5VQij",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_start_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZ7XVT1aYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["FrwDduo0lDq0IHlSB1K3t",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_B_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPU9fLWpKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["FsfwwRyy2A3CR0c-eO5EB",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjhrnvVHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["Ftz4Ri4VZlqN-d2p9IEBg",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_stop_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtdl0ZBUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["FvCXpWwS-9QW_3D_cEn25",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjUCba84XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["G-70yRyK0X1wfh1T_Ecj2",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc7KXGNSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["G0pze7NizAaFBrrym6zYY",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_C_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmr7qaiHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["G1GCUixRE4pG-3tHjPsml",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_B_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnc2PR6mojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["G1Ze5LfuTvKTVpYmEpD5j",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_stop_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIOrEglxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["G46KTuS2mkbnsdXNJVQ_y",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOm7Zw1VHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["GBjZ_rl5DW1xUhO6JfW8q",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwHwYL0T2j854CWbaITZyegfXimvd7s16cO0h"],
  ["GE6Huw7v_L_NiKlCczz8J",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_explosion_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2cTReRnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["GIxHUTMmBuUDfY3p0rs9F",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_dust_trail_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdba0V0MP62PI3ciLaYzgVX8FopBADxSrGmvQ"],
  ["GLwYhKTw5q_Ge0ZqIr-Lb",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3F2geN8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["GMekJ8jQu5jIHdkwkrEWv",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlvsaWzrWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["GROj_uU0_zpDbYh6mgSb0",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_impact_hit_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTQ0Gya5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["GUHU2V_nf9eECiJanezPE",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_D_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdEjyowP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["GUwnmPtC_0jO8e0vDzKJ0",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ48xoALlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["GWSR_4aeWFdl8gWTLjM4y",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_splatter_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQp3aMQjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["GWlyqgVIKPQvMpIXPUhd3",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6okQUUDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["G_BNzV7Fwt3LyixoHt2P2",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_electric_burst_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvNlxmMEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["GdJXzrZxAGj6Zhl3rwRR7",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTMMaym5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["GfRsnIP1T-zFr6nD-D0Ld",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_skull_puff_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyrQpqSukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["Gh2EXFfUOTepm3lLP4-2i",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_A_large_rainbow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu4ENMVCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["GnCn2GebpzvnAeQVFtHLA",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhBFcqxMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["GpLt6Ik_k1jiuolpw1cTw",52,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_magic_swirl_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHZhKXxQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["GpUdAje-xn6EtrJIQnpma",26,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_electricity_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnBVhCjmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["GqQvd4VkODrOkk5Jlh1_i",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFNzwTDG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["GqrepxDWFRP2KNTDZU7Ro",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJegJUr4yV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["GvUGp1Jezot1DJIOEL2TP",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjtChPZHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["Gw-CyvMhN11ait4lZU_ey",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqUUsgAdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["H2X71hgnGSDnMQbvSYqn1",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_C_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyq3fy9ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["H3ASDgRLFjcfVHBIZaxdT",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy6EcxcukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["H8_Iq_dR16100EVDR6Wsq",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuflo7CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8bI"],
  ["HAHQTQmk3PVvhaPIp8nj8",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_large_brown.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqEH7BsdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["HAjSmUz6UAvclloPzh5b1",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_D_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmRp4rHE4IMO5Goa7cgLxPJ0VC6lU8vbt1ApT"],
  ["HBE6lAHEXVa8Aqat-mjfM",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgUGa8ncU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["HEZoSpdDxyOZdQYGW-rP4",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_A_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvuUSlUEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["HEhI2uZBIykQOKzXaHDoW",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyAWAHaukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["HGPBXf4M3lkxD0LXYZ1xE",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdGyh4UP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["HGkh__uL_86kF1wzfqusm",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVLbOcoF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["HKm96IQgIy6REhZ9jQlfl",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn36DHRmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["HYTQ9yU5XoliMcXNaaU4y",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXDNnQIqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["Hegxws_sqjL6u1ZFscz-Q",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz6Gu7WemvaQu94EYJs8HpxVzofny6iPtbgCZ"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["HeuHDCM_Acl-HllS_-DVu",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_C_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoOyrVFZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["HqMFiFTK2zNETX6FDRLVZ",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/clock1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJp7i1JjbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["Hqnr6b0hyhP_F9Fw6GWbE",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPNTIxGpKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["HrR_1IS1L2Tqu5_KLM315",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEJTWqtrLfKL5D7TAFe29bymSaPCIQ846MdzG"],
  ["HsufNbBvg_SipRW4U8DiR",52,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_magic_swirl_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJViuGtJF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["HtKs5GH57HzXQRChAR_JV",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlJgxamjhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
  ["HtkUEzAPQBARoRqLOI4aA",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJp9mapBbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["HwR4K0dySaeX7yKOVxrhq",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIFPerUxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["I3lvI22qTFkVxnuUjZM-0",35,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_cure_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJm4reAoHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["I3qn3dRJ8kKzddQWM2FMD",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_boost_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmh49QF26OYrIJuNP1pvSyz29edFtKbngjRc"],
  ["I44KAOuIK9VCzB78ph7I3",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_C_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJua0cfVCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["I70LQy_llJi56PVckVXWH",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3txznu8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["I9aYhT5wMB",20,"https://utfs.io/f/Hzww9EQvYURJVO05n6F2veAXohUuE59nTQHRJIYjtiG18aF4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVO05n6F2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["IHQ5q-cNLOGEnFulOZ36m",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbpRnOAtYUndMi56GkX19q0A4PzyeIloBrEab"],
  ["IHZTRGtuW3VP5VrX4REaO",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnGLCk1mojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["IK3KCvh6FtfyjRHBrLPP3",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bite2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhbcIfCMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["ILYrsTwpOSSpp8rSUa1gG",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_orange_pop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHRNeVXQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["IMG8-u4gFYBiXqw2BUvKf",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe0UYu1yV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["IVnpjrhennn9-gRXnilOt",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2jdWvfukVH2MI5Lo4ehEfAXvZdcmtWqPg7r"],
  ["IbTGRhQ5gGnctyRpPVDLU",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_stop_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8X2mDAkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["IhRYdYvCvhPLzcZtxxPZ-",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJx8LvMmWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["IiJbs6_TKFEDuLegNYyVc",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSGN8zd3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["IvJZYePXG-FV_huh2hf_W",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1ljmcp6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["Ivl4n3xcpjUQ4v-AY9tbI",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJT6QTq5IU29dZYJPoOKSh5vmlqatMub3EigHe"],
  ["J-E3d0ALIOcVqMYx_m88a",21,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_B_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2Huex2nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["J0AVPB_j2wLI6TWEAfJ3a",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuj4LpICyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["J0uDFxaNrWRMh3sFyC5WS",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_C_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRK11tx0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["J3QubZONNZGwgtHwUGc5o",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGpIwZTRfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["J3y-LqnT7SO1keqkqWFEX",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_splatter_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJo8J8K5Z9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["J9uNbNbi-ulIcWrr3rq9h",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ858zybkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["JABQDWQMU6gbfs2MBk_bC",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhPbYoFMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["JADvtN77b6Q6HqBlewzVn",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMINwM3AtsO4cexqW2RDgkE3zZbNXSFGitmna"],
  ["JB_M0AWCdR0CpP5Ow2ZLQ",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeqh1igyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["JCnHm_VsF-rnFc1bWbkCS",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_blue_loop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJItnJvexfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["JDNbeedvDN94tVSOU-mFF",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpoR9t7lbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75"],
  ["JEX3VgerlBy6ht_ZW-MJc",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_D_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIIrlsfxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["JJeziy8zfw0KaXWni1lGF",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_A_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgGsDhWcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["JOK7KaN5olYJnB5qs7fwE",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzx4XQDemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["JOOAQi7Zkvf3pr1XVJKPK",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPTRhvmpKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["JP_BgQT6IAjwoc0oVGIIX",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8Bzigu9kkp45TvAnoIBa0rtCf1lbyXYjVKQ2"],
  ["JQEZdVlEBjzVjfAytQCsV",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_C_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7eHAFfXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["JQxmnMEaRsgVQktOfPMym",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFv09r4G2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["JWh15b2Ck6mny-HjFY1BA",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVi7DbzF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["JeJkCcftrtEbK5Ll4YNCL",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJS6mHy03jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["JfuLn-i7x8MB4PFf7Qm1T",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2djvQukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["JqygE6SutWjDYkGblwMnH",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSKiVn3jWrEB7TyZlmpoAxMK5Qi16kNPVJuHn"],
  ["Jt_TJvjmDx6muPK0oLL2L",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwE97BVT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["JxRbv_SsYY7tmlpFdliyR",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/slash4.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJa1PhlzYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["Jy8t6L_ziQXA_zccXtGQt",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJr1ECLVhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["K5rZT1eo1VsNc6s3m_i6r",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrSToUIhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["KAGh4nLnREW-snOn6P1Cf",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxwE8BoWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["KAYEQlonkK5aWc1_Dr0WQ",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_boost_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYPVG8qOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["KB3ASVyUivdLYZZyj5vBX",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH7eFdRQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["KF2KkqOsHAflzMZLNu1wy",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_loop_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHPFenfQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["KFWxtS5kd630hf902F7_i",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_C_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCuvBu2yV3OvUJQExAi0bGoIZDF74LqSnHRd"],
  ["KLL57Xfo2HhXRix33PX3v",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCYA47g26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["KN1_s6EW8N1KzQSif0DS4",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1RcoyE6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["KODmL7iwKFnshGwBAr-mc",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_skull_puff_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyrQpqSukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["KR6LSI2aFQQMQBIlLMpo7",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrbx04nhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["KV5IyY2hHPBIbBdsDkwYz",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpiOLPUbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["KWocE90rzQ4mInp3WK4g2",26,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_electricity_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJd3udNHP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["KXLw4VA3otraB2NmfVT9-",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxJGIYwWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["KYO1vUuGqX8Vx1UCNCcqP",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAOfBMeoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["KZ-pY0TcwxD2ZvowG8ZM8",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmb79iBHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["Kd0Hqn8q9AgcI1uQBFpq4",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUWVDiAMfUBdnwAX5LTajlNc4mrgzi0RJtqp"],
  ["Kfkfo4dtWFj5qwllz-UFm",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe4rCs5yV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["KgW3BQ6qO6RzysYl0cAXu",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/ice3.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmav50iHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["KhDYx0mVZSDsbBMI8xwXM",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_boost_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaVcTtmKYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQ"],
  ["Khu2t8rajDlyx031aKg8N",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8YbAURkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["Ki0wIYEb5F4GyFR_bUAnf",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6emfTt6DfT5pyNCaUruzhPtAJqb8Kj9mc1nl"],
  ["Kj1woFZb98tYeUh52wrVh",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZvAttwaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["KkkewpSd3-AljL4X2Uz8N",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6eymNSfDfT5pyNCaUruzhPtAJqb8Kj9mc1nl"],
  ["Kqqtz1rg7H71YJtVwXGx5",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRcSpn6A0udmODoNtpa0FMcwI4k2Eq7nJhyvj"],
  ["KtgCD2c6fr5np8ly8Xo7w",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeHoMlmyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["KyJHb3Kpkg0YUyU-5M7_0",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_loop_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHwesmYQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["L12hlWRZoqS3sUe0z_n0_",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbZFP2JbAtYUndMi56GkX19q0A4PzyeIloBrE"],
  ["LFKvs4OhANGRoVTScpEgD",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSpct93jWrEB7TyZlmpoAxMK5Qi16kNPVJuHn"],
  ["LH8IwF2wtTuAv2Se88Xhj",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8BCCDQfkkp45TvAnoIBa0rtCf1lbyXYjVKQ2"],
  ["LOF5cy34MSidI7A3XiInv",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYyD0QpOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["LTIAte8geEm_iEMunvUne",21,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4iLAUXlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["LVcoxFkxcaTC397l__wXE",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/arrow1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpggjCYbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["Lb2l6BCH-PPYa8biU9kTb",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/darkness3.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7CVqmfXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["LcwkBENNmFXWxoreY6BQR",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5upAEr797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["LdmTIEDlXk0KmmnaDGjGo",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_dust_trail_large_dark_brown.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcPoxb4SnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["Leoey0jo_F_zZ_MIe64OY",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_electric_burst_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDXSfBTzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["LfbEcjTB0LLqcx8TI1KrS",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4WuSM2lYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["LixiqzvEec-kxKnsdVhkm",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc6L58PSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["LnQ9shWNnJppXKDXgLYje",26,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_electricity_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHETcs8QvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["LrHBNg8OHN7DM_6UkxlKE",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_impact_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgVLr0ocU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["LrzTA3_oCCifaCUkaCxPm",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_stop_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2D6UJ1nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["Lu-jL68YmnwMUysuxFeLI",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_red_loop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJh3BR4hMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["LuhJc4fKu6QwrltA9cevC",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_stop_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIsKcgFxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["Lx7ybko4Cdt61H24VXKN3",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmm0dxsHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["Lx_KIrXslh_g3kSQBbvf6",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc8n2wmNSnxBpQqGNDcTHbLmYz8uXAl3oa54t"],
  ["LzOtTg9wWJVGvuzDJCKhd",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJW8rhqHvszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["M1Qrm5YkaMNBsvIZfAbJI",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_electric_burst_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1gVOag6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["M4Z2fovipZ10DuI_H4H60",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_D_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTkPby85IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["M4b1XERmG3pHQxz5j5sCT",4,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/smoke2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuiPgP6CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["M5cNCBIvpCp-LrWSBj1Jc",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5DKvx3797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["M9tSF4-WJfA5iSKKjFhtG",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDymXM4ezEwoh0WXMnscL279N8ayVQUCbRzS3"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["MB-Z1KBtKWbAHqFzyxWh8",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzWpcVaemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["MBkxC1fOcCx5uAia9PWZY",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJY7VjfVOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["MDr8NYbl13gnFoMs1W8pl",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_B_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhH3vpFMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["MI2Ia35Z3tEqtm2T5Chnb",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqqOYECdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["MKihhPvStjWXwZzmxVZ1t",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_splatter_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQUW1zAmojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["MKlcVoBAs6S_Nzmaklir9",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ886gw6kkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["MQNrM_vCKyAmC5zEHWEyt",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ84mCGSkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["MRjWfuAZzpcBXjnly6XCy",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZlNmIbaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["MSvY3OCuK8RAwEvVdy7vL",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_explosion_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJumhQlrCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["MTJbOBFoUghItGnm0GFou",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1pS9Y16bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["MWcxMbfhVs_TLQImzJujV",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_explosion_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4hJ3wnulYIif5CL8BKvMsOh2ZnmS7yHt0jTD"],
  ["MXqLGJhJ2GSrYPicTkiW0",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWLiVHDAvszvj71yaSYC0MDOmbko5q9JAGuLH"],
  ["MYRBVAheBZI8rOuyJod6v",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQltomQGjhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
  ["MYbdlrz_HOdXOqS2fpuTW",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAZKy2upKeUGyX2kj6u45AOQiSa1zYH0mqZo"],
  ["MZPOj6v8ckSuEoQVGulBR",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpRIn5ObKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["MjImAwwJtzSfPzR_-9GRg",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxnMrHRWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["MmMeti3eZCq9Y-Q4SpDFq",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6eQ0owfDfT5pyNCaUruzhPtAJqb8Kj9mc1nl"],
  ["MmTaPXNx_rOpk0hgYn8YH",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoFoLF4Z9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["MwGnXZjrdTsNG_eGpP80-",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_impact_hit_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtN7sV0UYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["MwUs3Jom82Q46-mezk9tF",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1ow9Oq6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["N-3zW0W2729wUFVWlGi9b",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1Y3QvU6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["N3SdQONYrpr1-acYFyG21",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7OsaG1XKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["N6SqtzHv0kzbwYmtLdo_l",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_red_pop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxcmI3dWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["N7WY27hdoZLyYEAfDWXGz",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3Z5xmq8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["N8rIHr9EqEjJXgkf7cu-I",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/smoke1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn8OfbUmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["NBqM5NqSuOgFtVnApfA5D",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmlVttj26OYrIJuNP1pvSyz29edFtKbngjRc"],
  ["NCpk2CE0rGPQSCBrV0NR_",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_A_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuJEt8WCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["ND5sBns_xC-hw8oxTsY6c",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCFPgjg26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["NEZ-6V4TUl84z8dn2Z-o8",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_C_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoY8F70CZ9MPZpHJ7VliuEWDfATdxhv62SXnm"],
  ["NGM4utaPwiP2uS8u2gER9",26,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_electricity_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyMQ3ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rpnw"],
  ["NIUw-u_hhOqtHF1tuVJWh",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_start_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjJTBaHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["NIfjafA5TLs4-2o3ddRU0",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_C_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEJArfu9LfKL5D7TAFe29bymSaPCIQ846MdzG"],
  ["NIulWXaIYW-_y_hijCDyC",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_C_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzOpEboemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["NKnYrxdtS_CtVTdyQ3UuM",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJA53a5loZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["NMa-HzuD6dCGVqwx-DGHE",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYF3Y2XpOMAlNnPZ41ev6fCGcFK3hmjX9I8W7"],
  ["NNClcxDfKKI4f846EAY55",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2lpkLVnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["NPLAA_tLt8YrNYx4KNMBU",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_small_rainbow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvJkwWyEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["NVPUKk549A10PywWim_D3",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMfihyQrWYxAsuC7ofQn9pM45OD0ERqkdBXJ"],
  ["N_dBY8GHN4qNuZwU1eJR2",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_stop_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRpZouN0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["Nc8Iq0vjJ687f890x7jHh",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_start_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH4hA7ZOQvYURJhgs76VZtf9wxpMa13Cq0iOn"],
  ["NcZB4vfaJBiWt_CbRqhpq",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_skull_puff_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXMc0h0qIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["Ne8BAVr7T5F1XCtA4hBaP",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_warp_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQUxDhpjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["NeS3EA8AyjTB-6RQRpnJK",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIBM3XMxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["Nf52qD7jnaCynCAghtXx3",4,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impact6.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbZMRZ9AtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["NiZsfMgIs3ThEqHS5UB53",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpznHxCbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["NoXILWuIdFjGgWXbU43Yd",3,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/darkness1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbZcW8jMAtYUndMi56GkX19q0A4PzyeIloBrE"],
  ["NpCFR6j95WySUw-w8qv87",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_loop_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMsNe6UrWYxAsuC7ofQn9pM45OD0ERqkdBXJ"],
  ["NqKnmIdd7dL7wxsdIwqPg",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu0BGvGCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["NtGdXdmvobJFdvtSIPprd",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_magic_spawn_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRzudFr0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["NzcFXg9I8ga8wjKh0gRx9",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbT3PCIAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["O3115JcntaBuoNQ9ZoQcA",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxPxSmOWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["O5u0WPaK4s3QTxdk-w1Ya",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_green_appear.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqSbpIOdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["O6O0ZLn7lHI1q3NUMzkxv",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHNEXowQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["O6u1zMz7iM3dwfgNVJ9y1",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJp9yqLFbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["O7Mkvv9PDWKWpR4yHHExp",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_C_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCUesz326OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["O7SyjADAScpw82Zqoevio",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQC5ZfTjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["OAyXiVuYzOjs0-ylhMn7W",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYF1IYPXOMAlNnPZ41ev6fCGcFK3hmjX9I8W7"],
  ["OJqVa-ACQIqNmMtSwbQJR",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyQqvGRukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["OKLVutpounX7YY5Vl9EjA",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeb7oEVyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["OMLxlCkdW1gVB8nSGnH0A",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDt0gX9zEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["ORtLrhs36pwY_q_GzWMUt",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/water5.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDr4mN1zEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["OS2mV9qQQjpc_yuUdeaWy",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzzGvBJemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["OSZPRD_KpzmJmWINmW4or",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJx5PNwgWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["OUpQpGq8PrJGhqWYjVnCa",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1zRYZZ6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["OUum85HRtLRGfwlbskw-b",21,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjlUpMFHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["OWu-upj7icnJ_dvV_KCqN",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_red_appear.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5ERS5e797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["OaG6NieshgxJ9VbVW5Hgo",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOoOZSDVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["OgPYsE8VcqtywqCEGcXLa",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGCPtqJRfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["Ogim56a7cTjNupzCqRRxt",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_magic_spawn_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVytlo6F2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["OnngYWGLdWVInks13DnIM",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_start_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOP9wl0VHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["Ou58ZEWnXnNNdl9IOMAjv",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwVFll0T2j854CWbaITZyegfXimvd7s16cO0h"],
  ["Ouql9XVn8O6HqgyN_0NDO",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ399WWBK8pYHJX5rdkUTfOKtvu2eGIELmSWqB"],
  ["OvILxb_kHMg-oERH49tiw",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXOhrTdqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["OzzofRtuLenL14Bqei89b",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxE5ytkkWZsq9k0Von5rUfP6OgQ2TyptCKHS4"],
  ["P1dg6vcjn-ZodYZRN8HAJ",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_A_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuZBBaRCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["P3SKdOcgOfT_K-4wzt7Xh",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_stop_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy7omsfukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["P4n_Yp0R1D2vJw6gxkibc",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_splatter_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQlpl2cmojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["P8i3pjdeuEprrFF8r1234",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_D_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaNM0scYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["P8n6UeV2kXWFuA9GuuJ_t",52,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_magic_swirl_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJed0PkoyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["PFYu2sR7XQ8x9GHCnlI1_",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqp0virPdkOZgJQ8mGRcdx3SsWvPelyYFTt5V"],
  ["PH-nwVafFye8Oj45RL_Qe",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/ice2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQL67v1mojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["PMtCNXpkjWeKLQpekRSpC",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzgSHtZemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["PMtWmFLknQtrXm3wZ3TfL",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlsNM4xjhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
  ["PP4qSlbmoWS2G0AM0bo0X",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0b1j7OgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["PUyNBs4e8zqsEPHdXpS2X",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjOSoP24XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["PZBiTLLB7IGg8gKFWzKZD",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4hiGHVklYIif5CL8BKvMsOh2ZnmS7yHt0jTD"],
  ["PkChogypjU-6qtwk3jXpK",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeTTDdYyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["PnTEaixzVpxR1o4WduJCW",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjM4v8THE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["PpJlVFEg5bgntisQEx_dG",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnDRctimojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["PxyFYcSAiE-iIVWsWREyi",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlixtWUjhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
  ["PzKH9Y4KJ97Wnu_rIIndv",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaLvKPeYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["Q1xfgHBqOsTMoUZ9rADtD",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaC08gCYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["Q2RHxKriar6zuJh4qxSp7",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/slash5.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJr9xLXPhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["Q383EHkDYQbIH6MDenReR",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_large_gray.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqjPp03dkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["Q4BXcjVsMeOATYZi0d-l7",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_B_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6aTVg0DfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["Q7ll3OhFLD925uW8-ydrL",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgqp6w6cU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["QGGTT9zRi6vFyVBEKirA2",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJX2NvbsqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["QHVhJBcIF-YSbThIRZOA6",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy368YsukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["QK0KmwFbmGrMC3O8zbd2V",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSf5uqE3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["QPMldjVrbvAoUiHtsSFwJ",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVQsm0MF2veAXohUuE59nTQHRJIYjtiG18aF4"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["QQTWnAnVcPZ-5hYpg9nOV",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVVECPiF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["QUllrz1VDlx6El_iBn77M",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoO0qo2Z9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["QX34mzda3mmd9JOewJtGf",35,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_cure_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH4vEgzLQvYURJhgs76VZtf9wxpMa13Cq0iOn"],
  ["QYOAZndvqL7Dr6iqRHRQ0",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_C_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8laFJEkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["Q_ME4pQBuZvSbQmR2uavQ",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/claw1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7tE9b6XKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["QbbxfeOf2hLDDLgaVoKfH",4,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/hit.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2F8tkpnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["Qd-mop1FtPZoltprsvBXC",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnWxK1rmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["QfRucAiNAmQGB56Qy1QHX",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_C_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw08kYZT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["QgsljoZSCOKhdQxCIGnTU",29,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_D_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8pXeL5kkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["Qh8mB3rctM_ENJOFllqTD",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJleRFP8rWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["QlEryfICixKUNcZeeq8GJ",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1sKPgZ6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["QpS2Ib6lYVV_yJ9CktuJl",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCNRBxM26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["QrYPNYPIPWEZHuToBdB4D",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYFRlZltOMAlNnPZ41ev6fCGcFK3hmjX9I8W7"],
  ["QyrFuSEhlsTKAsGageEL_",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvfwh07lEmSnXwslYEpV1yOeNL8gMtqhjPdf3"],
  ["R0-e0WOhlC12gx6z4Y3l8",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHSBZOUQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["R0oC4s2PdaBDPNChASmhc",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3fYcDL8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["R7RPL20H4J4lzL-ALEHlw",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdEVNVYP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["R9AftsxTGnW6QggecYopt",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJul7bomCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["RAnQEZSTAwqeCEIil6qLq",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGldOwVRfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["RECtYBmxV1hVBT7kv38cH",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQXavbFjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["RFyKukucpOs2PUQeUYl66",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjEBOtH4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["RN3nzzezFAkgO5pYE3Lmn",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTmyzim5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["RNLN3kNdS9g8QEfEd0YFA",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzlbVCtemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["RPkP26mBS2s4GQxoA6JA7",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1vT78s6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["RTx6N-fyMjDjC2NA0Y08D",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_stop_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvu7mbZEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["RUJUpkzBI14QNms2JM5-z",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_explosion_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4Jc2sOlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["RbE9FBrvZiKzr_l1hUWKT",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJghrEnQcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["ReTdKPjWG4djJtfqunVQm",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVNCIaIF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["RevLalidIwgZrp9hbMCw9",21,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJylSdf1ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["RgeATCH5Lfp1S7q6PXDZ5",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJP5WA9gpKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["RoiquJZcRxq9VgPtxeNHM",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_boost_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEXki5CLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["Ru2iBrYU2JXpC8QkGDRGG",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0k6yjoG2iOewJtjGzvNcmEX3TBnoSfMDZPH"],
  ["Rvw33J6rVG9Ah76t9CvoP",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_C_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH3V0qRQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["S0jt8cZWblelvVmvhdN76",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6gdpYGDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["S1Llkp0bsv1hSBUc8vNfB",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAZKsL1pKeUGyX2kj6u45AOQiSa1zYH0mqZo"],
  ["S32sENxtDLUCePG0J6HUH",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVR1dun6F2veAXohUuE59nTQHRJIYjtiG18aF"],
  ["S9z3VmAiUbGSkMQJQDJDY",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7dPV7zgXKPBOUWGyFuM4DlL1v5HNTZhkte0z"],
  ["SBLdLXK7FeAmFZTt5V6fV",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_magic_spawn_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQf9gTrjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["SExcJbFnNorhjOSle_hla",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdYWwehP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["SFaa3-yNugt6YeEl_GkAS",35,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_cure_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFaI5L9G2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["SG2Pb_VLDmTFA_9G7fXnO",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_A_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjeyFLZ4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["SGcawHASz5d1BAp9cet1j",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_C_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmwvuLaHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["SNpuXSpUOSWJjl_tW9jkp",4,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/dust2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIvscswOxfOewksxBoS1HQCihpL7c42Ky9uUF"],
  ["SVfV5M85szv3Vg-l7-bi_",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCNZK4D26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["SW4OqBjlCT9cLFGPuTCmJ",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHD1Uc6QvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["SbqjR-TPnhUSlFFPHk3lQ",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjrPBLWHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["Sddg9Bu_oBaB9t8-qwvsK",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaN0Hv1YYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["SeIQhqw8PB3tVP748ZKm7",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRzEjW50udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["SeXMK6VZxBCEom98UJeXY",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ595c3d797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["SffwftGfcPWSXPX8oSM6X",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpo82I8pbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75"],
  ["Sg3CoHfSsTu-cIvT3B2We",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8rEMUfkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["Sg7ofdz9QeMEz3s9wwMbj",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFtvcc5G2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["SiUQDQpwJtum1406L89gV",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnxIaqCmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["SjhlbV45-v1HWCK8G8kXt",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJny86tvmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["SkML1hBhvdYrKhZiFdgWW",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_B_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnaPDVjmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["SnkJwlN56cCtVtdPij_d-",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_C_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnfiFSEmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["Stzc5dVpBDiyPJ-JDwlIO",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_bite_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJttxcX4UYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["Sv8bI04SruVpJct8WUkev",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_D_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2V3Ed4nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["SvAFn0W_yIgpHOjK9g2FZ",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJynRTkdukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["SyFfi8i37f5t9MGWo-1w2",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhfIsmEMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["T0iPNMHdD2F_SQfza_w66",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_boost_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXGivTpqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["T3-uNpPlJAIeSb9MPfeDG",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8fGhrdkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["T4rM-hZQSQtToO_SKEDJl",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/slash2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJj0qK3Y4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["T9NChDC93qjk3csb_LKdW",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcVCkxdSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["TGA1qlB68QFgg90RO67SN",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQoXWTCjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["TGg1cN0G_Q0lykG4LS2_u",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_explosion_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ686NSfDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["TIcKOs-hilpHs9YNKniOP",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_loop_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpLYmaabKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["TIv4fCchsRccK6dfxV0uT",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzG4Au9emvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["TOF1Wum6LWRNh837Jhdui",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUf3tZoMfUBdnwAX5LTajlNc4mrgzi0RJtqp"],
  ["TOVI15EcszxN_lLXICnsE",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJD8wNlDzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["TOWEhkTaG77D42rE8f34J",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvdiBmGEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["TPJW99opgJVIXkOoIsNLL",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6ehqaQODfT5pyNCaUruzhPtAJqb8Kj9mc1nl"],
  ["TSmIQGaONz67wDHYh9eIP",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_warp_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJV3LX5RF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["Tau-kPgXfS6M_cfga94zf",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_power_up_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpyx53sbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["Taza-JKdaDMhcOqAi-hG9",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_C_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJukavTYCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["ThY1wQq19DSaNRON-7WWA",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlI53IBrWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["Tj3yKNurGaWxqANcLJpqO",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_loop_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6eQnZsADfT5pyNCaUruzhPtAJqb8Kj9mc1nl"],
  ["TmMjK68q2QearqsB26rKS",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJU2ou3hILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["Tp_X5YbW6-Xec1pUlhFub",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrHSALwhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["TqoYZwMECMfQnH5enTNhA",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_impact_hit_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyOQCzWukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["TqsM337HHJ1MzTkAM8g-Z",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEcWTXlLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["TzOvWudxaIsOYRf4Y1xAt",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhsAU2RMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["U0092Dy-43kyc7ziHb_mb",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDktGkQzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["U0fdBF-sH0rl6WLOnE7OX",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmE6e1yHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["U4oQMG7IG9A2eF4-O7dhe",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fire2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSigZWR3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["U4s9yMq3IRb5rO1l1eRLm",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQ8pzvmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["U5RuZQS6JFGpwRcQKE_SY",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnu30q2mojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["UAe9cywWSF_Jw78KOdwU5",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_loop_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmF4r4kHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["UC1t2XfYLeWb9mfkLq3Ml",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_large_gray.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJetvLEyV3OvUJQExAi0bGoIZDF74LqSnHRdpa"],
  ["UHHfDO6E8jxkONW-mfhS2",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJC7PTVB26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["UHKYdlrj97S9DgqJzlavM",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_loop_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyimzRJukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["UHf1YOARS56jOd_rsgVn-",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_stop_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJexW4MlyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["ULxOTgcr1Gl9XIqmXNpnE",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJySnK0CukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["UUkIQEQwEso2UDfOcw4Ux",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRAPxoU0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["UUx6996s5P-JIqS988Rq7",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_bite_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ21XvdonMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["UWD8qKWu-rYhvanl5FOhN",29,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_D_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ27V3p0nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["UXJWkL8A2OkmvoPXGwxd0",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_splatter_small_gray.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg3eeDHPcU9cpECTimBdjaqbNn7vQsxGR1wLk"],
  ["UbREjrTQR5PGIvoOwWmO7",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrttZxF8huJPmdY8zI2ptZXAoEj1c6BMKvrQO"],
  ["UfiZCbF2xEv6VMIuItaC0",4,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/diamond2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTKomp15IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["UlCppAUiRGZ0YX6CyVu1h",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDRCijZzEwoh0WXMnscL279N8ayVQUCbRzS3p"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["UsluMNJwRVXuZTQEnYsIt",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ51ybHX797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["Uw4PeaIQ9sINCRFYJMPDv",35,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_cure_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtxI2TEnUYJDfpFXWm3nrcPluEtIZqyLkaSV1"],
  ["UwCjLoAEIRufcegNXdc1y",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQOsfvajhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["UyDrI6tmOR74QabHbuDMy",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMIXsppktsO4cexqW2RDgkE3zZbNXSFGitmna"],
  ["Uz12trghG_hUkAsP3k1jm",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_D_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH1j7hCQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["V0_x0kemZeJ0qWDCdJHnz",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0WpeLogrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["V0bt8L9AoAK7uQ65W2iLZ",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ20KaYynMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["V6PRvyRWMxTIfUb0akafb",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAPAvAEoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["V8XZEncPjIADm5fS8cW8Q",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_A_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0HWdW6grYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["VCyZrtXxOqWitX6T11zIg",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQTurs0jhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["VF8GhvDgkO1fsswMt2Jw_",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_skull_puff_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF5nDeuG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["VKGNEhRR8GWi2NL3gE-O8",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_white_pop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFzTHucG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["VMft99LeB_qQggEw_GrKi",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc89rLjBSnxBpQqGNDcTHbLmYz8uXAl3oa54t"],
  ["VMh-sytFhi5u1z6FZFME0",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAYqKQ0pKeUGyX2kj6u45AOQiSa1zYH0mqZo"],
  ["VNrC5DgGsg3zl0pTxCk3H",35,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_cure_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8vNL7wkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["VOBtBFDHJJns7Bs3hzbMS",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_C_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6LdT5mDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["VPqndBvuA3hK5dJihWtHe",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/lightning4.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJO60wg9VHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["VWjRqiTL7rsb42S9mOkNq",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy16iAYukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["VambwQ9hQ_duLbC4nCVkF",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8Ir3zUkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["Vi2gGG1w2RWCcDmVATriJ",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_explosion_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlJS5GyjhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
  ["VniHh7yFiuh4oPF5vs8gg",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2YShawnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["Vo4K8fxuKG1GySO8K9HNs",52,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_magic_swirl_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCafLDK26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["VpljqdiSdXOGJ1EjDVtBJ",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_A_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHxdsPsQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["VtIwKs5vBxwNiRoczfmTo",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_large_rainbow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgADrTucU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["W-iq2FwaYZkqwQSAXkqyX",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxEECNwNWZsq9k0Von5rUfP6OgQ2TyptCKHS4"],
  ["W0Hyv7gQYulBc2hCE148Y",22,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_lightning_aura_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuKnm7WCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["W2C1rvqdVbhWzfrQtMHNE",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_stop_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0S9pu9PgrYldRWJcD6vE10SjNsXHeA9pVMfQ"],
  ["W3k1h_nF5bu754Ve8Ge5I",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ70jtoBXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["W7WhApY4Q_Q98jdX2HJAM",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qovH8f797jl4ubX8xrRqTZasyMp2WA5eLGU"],
  ["W8iRzov9by5P1hXFIScQo",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_A_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2R7kTrnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["W9bCHWqQ2qgL0CDkaJ2f7",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbsf6C5AtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["W9xga2YIqz63J2pYoFYO3",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/earth5.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmqbI2vHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["WEx0-_n0ekcGyY9FD4wJk",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXij8ZIqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["WIPcDd8TU6YLB9PWJSQFW",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOra6wOVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["WIkjbq9-KSEkGEXMDVPjT",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJq1HslldkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["WJftTthNpQKj6e-R1iE5C",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_stop_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMyuTKNtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["WL9CCZfAz2jmLcDBj5moJ",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUqUTxJILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["WLJxkavuPdA_-_qvjiQu3",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaVF4UwuYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQ"],
  ["WNhppiEEzQ8HnX1D_bASP",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzddsGJemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["WOlrm58QAgGqN-Tw-u8e3",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZdR464aYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["WPAFy9DvPncIrrYOZ6doI",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_electric_burst_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCpRWRM26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["WQ8ldPcJ1nhbtZSqH3K82",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_bite_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSXGM7M3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["WRJD_ktFk_BWceMBKiD7q",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_skull_puff_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrWETAlhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["WRcKS9epplzkPIYGnGtpU",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnfk0QCmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["WS02Fp-p5E-sbUy-TKvYi",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_D_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQlLAn4mojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["WVFQwnzNINBNwLsLacdec",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZiRyNKaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["WYjxtwsCk2voYATOcz2MY",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSIYeyj3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["WfaJt49h4DerM-5YCfORB",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_D_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmO73jpHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["WffUdOKJhPXBNb5u6pVLY",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_electric_burst_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZtR8VqaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["WgFFGjl1GesSvdjubv0LI",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_C_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJePJ3fwyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["Wgr3-ILKi_8HKfPs0buYl",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ7CaGojhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["WkwwRm3q_P7MJfsLT4i4v",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzlxQboemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["Wmul-K82VY4nvAAMx87l8",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcgHPPHSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["Wn1gJb7n93unDI5OVpwCy",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGqLdATRfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["WnbBT7zIiBc8jH0Algdu8",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_D_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdG9ZJKP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["WnrsS_gHar_zWKJ1SyL_Z",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6eM8B0sDfT5pyNCaUruzhPtAJqb8Kj9mc1nl"],
  ["WqAvDZQGguAEhGWoBj_Zb",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_yellow_pop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGgkzh1NRfoVrha0LP4mAS5KM7wtiZbUNXJxd"],
  ["WtE9cfewDiC4imqPS6Y22",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_splatter_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMIfblgStsO4cexqW2RDgkE3zZbNXSFGitmna"],
  ["WtzHBVyvUySXtn63YB0he",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2y9ul3nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["X0DAW_Bzwm1eHAJaQKKXE",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnqsS8smojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["X0RQd-vWzw4COkceriGA3",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy5fEGMukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["X2NtkacoTsZshm6zndxqQ",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQMdahljhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["X2jyvcUE3LQno6lDv-PO2",22,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_lightning_aura_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjz6P6L4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["X32FgBGqES-eDreOlVb6X",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoY8UXheZ9MPZpHJ7VliuEWDfATdxhv62SXnm"],
  ["X4E1B9rXasbQBMIingJlJ",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe29ntAyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["X7gOA7S_cO4aiiUacgQ5P",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUV0aiaILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["XGE2nXWVnEQ6S01eNb4f9",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFX4MCkG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["XIUcMFeTgIACrgKD2AO__",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJA6T9LzoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["XPGM8fwrV8KJM6l6QFRpe",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnqQTRnmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["XPpvCeL_r1knCAWhTwM7b",4,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/dust1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2p0XhGnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["XRHdRadP0ShQVowSw_NMj",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqpY1q4QdkOZgJQ8mGRcdx3SsWvPelyYFTt5V"],
  ["XS-rUW7ZDRpuC0CNYjFx-",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIL0LuvxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["XVaIpFyUFIPI7rizxodRt",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg6hzyOcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["XYA1oxCBp1zJwWoQFvAkd",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJj2AOu94XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["Xa7Ikceo4e5LB51GlkdQJ",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHdeHF7QvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["XbE1fx85keNNSn5ydtxxX",35,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_cure_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrHSSXshuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["Xc-vhLmo-Mf_92ObAJYlj",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuFIMS9CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["XcI5P8kEh3dAAtakQpB5T",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_D_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeEFeajyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["XhdENkJhSd7ZQf3W2SWx7",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_C_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2Sk9VFnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["XjLZDZh3uLTFOc9cgnntd",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_green_appear.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVprwmqF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["XjLfYWxJTiW0hSQn2UiBO",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVRGSSLBF2veAXohUuE59nTQHRJIYjtiG18aF"],
  ["XkIU13AXeFp3EbB5GE0fD",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_impact_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrn6ZBQhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["Xkl8ZTbkZDfR8TLPWnq3m",52,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_magic_swirl_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqppMSORdkOZgJQ8mGRcdx3SsWvPelyYFTt5V"],
  ["XmhFHRKlmd4nP6aFEnWKd",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_stop_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPTPrAhpKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["XznC_jJ3WI-UdHFFQ_0fD",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPA0S4MSpKeUGyX2kj6u45AOQiSa1zYH0mqZo"],
  ["Y-DcOpVjw8ewrblB34DSg",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_A_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhgFooYMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["Y0bqiYKEe25Wc1QWfN4Fb",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunrwDSkCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8"],
  ["Y9dcyaGsZ2l80vWppOioI",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMIx1ByGtsO4cexqW2RDgkE3zZbNXSFGitmna"],
  ["YAcW_xbp7lfC6PpJ3Kjs-",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMB4NDRtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["YFeWHO7ZSJNttvalMDJ6o",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_red_appear.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7vJJnBXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["YGc4ULVTcPYRD9Hl5cPRz",21,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgInLvlcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["YMWp_B1LxH0IubfmWTTlH",35,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_cure_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQhohN8mojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["YOn-H5pAwlEqFKX1MpIUJ",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_green_pop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWLpILY5vszvj71yaSYC0MDOmbko5q9JAGuLH"],
  ["YPnFRJrnh7QZakW7242HS",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhakKDeMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["YQ_pxZKFj_J60167MGNJO",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJagd4FVYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["YRKBERqDqzlkAEwUA-7u7",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAWitZXoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["YYaN1sUD1ftyBkiwxC0Vg",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_green_loop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOs3reDVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["YZAwAJcZ4ctb8RRZ1MDFY",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJP7NfyIpKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["Y_qmQQFqgtY8XckrbR6Jp",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ7pwK8jhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["Ya7Z_Pw7ieMufT7ctj11m",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZOV7q27aYQrBIUTu69nkMxWmS4ah0O7LVCp8"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["YcHK_N7yngmUmmXrjKiZQ",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqIEKWYdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["YhJoTRDY6cpNajcdnhjm9",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3X0YRM8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["YhVyojA4C9nW7ydE7uTjB",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc8kA3rBSnxBpQqGNDcTHbLmYz8uXAl3oa54t"],
  ["Yhgv_oX9rdlceqaFboAIF",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_large_gray.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc88WuKjSnxBpQqGNDcTHbLmYz8uXAl3oa54t"],
  ["Ykh2QkoVLyBbsISXj5sxa",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJx52k2TWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["YkotLx5u8AkBiFMX-xSaJ",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVJ9kqNF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["YlPy59QdJn4-1qkhVh0Rn",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/lightning1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ39C29xv8pYHJX5rdkUTfOKtvu2eGIELmSWqB"],
  ["YnyfGs1VR7ZckxuHkaA1H",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe2JVt6yV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["Yomow-b9PlY0bAH8bo_jQ",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/water1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn8hypimojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["Yp9salHodSdSkwMqfRH29",4,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/diamond1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJATPgVyoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["YrnrvO4wsWWhgHI-Tn7A9",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmtvZbyHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["YszjgPU9vkuHzHHKLUvxx",29,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_D_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRsBMia0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["YwPT7yelZfmS_Tyi66vhe",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_boost_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2jsTh6ukVH2MI5Lo4ehEfAXvZdcmtWqPg7r"],
  ["YwY1unJI_1AkxEDhI6shB",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVjdrajF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["YxR6W2Ua29Lqv5VOPnohy",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_impact_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJj0IE1m4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["YxRYb4EsXzRXWnACRT8ac",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_warp_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzHWRSWemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["Z0DP0IaKDseCwv6djVyWM",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnXc3JumojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["Z1FPUswN8V33qXHuscE70",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw7XSXEBT2j854CWbaITZyegfXimvd7s16cO0"],
  ["Z1sjv_q6pogVTUgcwWoyS",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbkaCylAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["Z27L-Fmwz0iTNQmt3RYLz",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_B_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQgepgijhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["Z3cqzD0JgI9gBZOrsOnZn",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/heal2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJV0YIk0F2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["Z88hIyaBqF3E6rqqDcX9Y",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_D_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjmvvNE4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["Z8UyYHfoXb0AI6QfPci6a",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_D_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ03iwIsgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["ZAW3GVRiM_JG-8-VNVV27",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_large_brown.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4cvvGklYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["ZCUr3nk3nsFHgbL7SY3Zy",22,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_lightning_aura_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtfu1eQUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["ZD9yvmn5-Dg3eDAuhCOrS",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCIAxXYyV3OvUJQExAi0bGoIZDF74LqSnHRd"],
  ["ZDvfQISSw42VL-y-Hj65D",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_stop_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJx8jcUNWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["ZIhoqEaJ9MpMlgkgZbuWw",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGToxC7RfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["ZJLRJCxAGqJ6OiawVlw2z",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_loop_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJI1N1rzxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["ZLdxN1he003czRaig_joS",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8Bn7s0ekkp45TvAnoIBa0rtCf1lbyXYjVKQ2"],
  ["ZPgwO32N6ioVz_dtb_DPC",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQfXBWRmojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["ZRJbRpmfnnEnyszZT0A__",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuujhDBCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["ZS60nRnBIwV2Qsq2nLI8X",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHciefHQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["ZSTp2XxheUI_FlmUcSlAq",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnETF42mojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["ZVdFXPaursVLHinr7JoNK",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/lightning2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF6OdVWG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["ZVy75wGzFnVhCdrxBcFuM",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu0Wmz4CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["ZW67zAWbyCGCV7fR5REJb",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUt0178MfUBdnwAX5LTajlNc4mrgzi0RJtqp"],
  ["ZZKDriSCpmBk4gv19OkCj",22,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_lightning_aura_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJE0RuW9LfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["ZZSwi_rfG_6yM0eo2DW8G",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTJHr2E5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["ZaVAb9XwJ3ZLJ30ozUz1z",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQNkgFmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["ZbvvCtsjYBSZznm-6YGvf",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_impact_hit_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJedMgPnyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["ZcJEvg1dOzma9jrL6UbIP",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_loop_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4mkZORlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["Ze_ZFSZgOTU2UvkG1TQO1",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_skull_puff_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtPCkT5UYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["Zh5yOUtfmUVdLNNmNNa8e",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_skull_puff_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVwg6inF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["ZiUhKJnllzrXPE6AkP8sO",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTWqGri5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["ZjnAfOpV2-Xky5x86UNmL",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUWCbWhMfUBdnwAX5LTajlNc4mrgzi0RJtqp"],
  ["Zjnec4VsDhfVTjh6mfl9L",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ29eQYXnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["ZkfJy4Q0-VSLoVg6aQe5t",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOCw1erVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["ZlbAqni3N0kJltyRNQBn0",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHqn6ijQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["ZoVBbCxhtkXVIV1Kw_FOB",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyHjbfGukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["ZuHtHqgOkMRn6F0lMhvhr",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIRlMDJxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["Zuh2bWBsvdRCNmYbz02ot",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_B_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDyCK94gzEwoh0WXMnscL279N8ayVQUCbRzS3"],
  ["_1DYcyG2wssosv9Tp6qvV",52,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_magic_swirl_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0zKdO7G2iOewJtjGzvNcmEX3TBnoSfMDZPH"],
  ["_5LgFsd5S-hxdK5k00rzG",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJh6ZHzWMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["_8cJRNCz8XmufLHOgeSiz",29,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_D_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0SztN0G2iOewJtjGzvNcmEX3TBnoSfMDZPH"],
  ["_Bg0LAEz3J_oiSqF8dSz3",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJak3zO2YYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["_ET__XK80Nb0w4mEBk1cR",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_stop_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJytVrfHukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["_F0yY454F5TQs9Tm4cmPq",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUENiWGMfUBdnwAX5LTajlNc4mrgzi0RJtqp"],
  ["_Gdw782HcqDkWL9LsI3iS",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6tjhMcDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["_I9tkN9OMOf4Jc66xxC_G",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_large_brown.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJA6VFQ4oZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["_JO9l1hkZxhhl_R-H1GLq",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmgVcjFHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["_JZWMLaZjRe6qOuS3M6ED",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_D_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZbwoDLaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["_KS-EnJhtPwbch4z3x5gb",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTTHJhh5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["_LXkKSw5-ojoJmLSumeyC",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMp1rzHtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["_LrcjJFfv9R9DuY-9h0aX",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTjVUXP5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["_MBios8vhge1V6xmTXs05",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_explosion_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0cjbLXG2iOewJtjGzvNcmEX3TBnoSfMDZPH"],
  ["_MYfkXmwEqacUxx3FSIGm",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbqutqAtYUndMi56GkX19q0A4PzyeIloBrEab"],
  ["_N9l5PyNjBHg96QTOypEu",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_loop_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3F5lwK8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["_OrSmastQqdOFm3o3LeSm",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5HgcSA797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["_PzsQJm4u_JwYc1ACN_RS",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6e1aLXDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["_QorL8PfMvO-UaOVLpDQv",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/slash3.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYCSqGUOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["_SDoCZx8KcS2AhOE8M9ZK",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoYgG3FGZ9MPZpHJ7VliuEWDfATdxhv62SXnm"],
  ["_TUOtQXT7Ozmj8m4XI-or",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSxh8uS3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["_jKiADSA6l9GcXYGZijiu",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_C_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJP96dF1pKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["_kC9oh1ADfjtPFiSYVp6q",29,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_D_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH4vIpE4QvYURJhgs76VZtf9wxpMa13Cq0iOn"],
  ["_mz627TBeLmQwWenFEkZl",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ028GnQgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["_oAhGeTWgzUkXEb0bwp7F",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJERKC7tLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["_o_qp-GGag-snwv7EKZNg",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVwfbSiF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["_pAo89nHkoPtgeOujEAQD",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxUbsPrWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["_rG0HTRqKW3_-eo2IUdmZ",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPdGmGAqIOpAoLKbZ4nW9Rsil2V67yuFwQhq"],
  ["_rN8XLRzLk3W_MVUhsZFC",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_D_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyy3toYukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["_sQospjO9VCPTzMtGeZDW",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlKvdWirWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["_sl-D1-HgRXPgW2RnPojl",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF8NUgXG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["_thEByngeDlRF7fNMnMxg",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHfoJGCQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["_zAJV-6Orty8vSGUuLRxX",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_start_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJA6WEGRoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["a8v_Y_c3KLZ36lyX90WBe",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ79osoHXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["aBToiPyE3B-700oCLsI58",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCvUHsG26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["aC7xc0qznA0OjPA8NAf-o",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2qAkiwnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["aNUN6JQtPJOOKLvmIaG36",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_magic_spawn_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg2AS4xcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["aO4lLQa0nmSuqxfJrI6qF",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPA3OfMipKeUGyX2kj6u45AOQiSa1zYH0mqZo"],
  ["aQzJPhLB8zQh2xhrH89GD",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_electric_burst_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeOli6HyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["aWZTumThqc4Vl5QQ6a52u",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_C_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpoO7ilLbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75"],
  ["aWpvsVEzwjViiF08Q6gzm",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_impact_hit_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5IgnPK797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["aXFeKchHSSV4coil4MN5D",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4haRj0lYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["aXv8mpX23EZXyIPCLif0k",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUCyoTZILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["ac7IkYhQhoplFY-kYX359",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJufgicdCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["ag-aowAX-p_jOL2CyRITe",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzZSlNKemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["ahf3LKcJv2oJy4entlz4Q",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_small_gray.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWPQ7wDvszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["ai6bYf_EZw28-TlZ350BO",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEAAz1pLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["aiaegA3NXbL5gR6R6kAtW",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_explosion_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJr6RuF7huJPmdY8zI2ptZXAoEj1c6BMKvrQOx"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["b5zr5lBBFg9uYPpiuuOLs",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_red_pop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJT6OFug5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["b9vGQ2WF_8spwNCgk1uzr",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmBUL8HE4IMO5Goa7cgLxPJ0VC6lU8vbt1ApT"],
  ["bFR-sh2vI5ftNBODGrlyn",22,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_lightning_aura_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunhFWRyCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8"],
  ["bFu5jk2S0yOxaAr-olXUP",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_C_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8wBGU4kkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["bJy2IjRKmAVYEoXUYmXv5",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/water3.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuCEHBjemvaQu94EYJs8HpxVzofny6iPtbgC"],
  ["bPYsoNcg-Z0vy3-GHXT-c",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHhfDN2QvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["bPeMlS_wCwn15q1AjUcit",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HM8oBGnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b"],
  ["bQU3y5X-JLgGbKCeVLsKu",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg36AClhcU9cpECTimBdjaqbNn7vQsxGR1wLk"],
  ["bQzN1rwDM-RYSzA63WWaJ",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzkky4oemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["bULxOpwdva_7LOyqnG30p",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgHJxFHcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["bWVBg_WFVRFWePnoNUDSC",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_D_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4c73C3lYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["bZ_E5tO-LUycZk2-kA-Pu",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTeaA6G5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["b_FR8EULoOR_rEPBiKEoO",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAhbbz0oZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["bd3BiU_175fRhKFE6B1yJ",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAJdsvnoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["be1rCga6w-Oo2DPkMbfNn",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQr3b1xjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["biFmkmADukbVT5OPhnGTa",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_warp_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtG9jJgUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["bpoZVWJtF6q5Hqy1mNTJn",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlvcRdqrWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["btCFBWhA2CqgEFBFvBThq",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAOTx5YpKeUGyX2kj6u45AOQiSa1zYH0mqZo"],
  ["btEAc-xJhk6AWa5zT8O1z",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHkCZ7TQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["bxyWvZI3yEmuY6YRi_Dmd",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcDAnMpSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["byKeFKfL1ieFV85VXkZIh",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZb8PCBaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["byyAY-L9s-mO_xehjw4kM",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1RScXY6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["c2Nbwye4-TlX5sfOwDr_G",21,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpms5FvbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["c4FqDZWFZOdWn86o6nPL7",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/wind3.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgTQDzncU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["c4uauU27gY-IUQLX-NbIW",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRUSm4b0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["c5qB-X0YTGwIMhM1N2vBp",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjU2pytHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["c7t7xTZHXKr_MR2LRRES9",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyJ8t8yukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["c8RctyqS8Sfi8egCOw5Vk",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjJUnODHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["cCdYyL973PKBT5OMR-fh7",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUTDosuMfUBdnwAX5LTajlNc4mrgzi0RJtqp"],
  ["cEZ57gWAori4w0WBmoRA7",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHqxtJuQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["cGisPqi47uuIgIyF_vjdE",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6uZZSYDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["cGrpl69qBjKY_T6rksy42",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAaSznAVoZUC4muiGcQNzjfEndY5y1w20B8hT"],
  ["cLPF2zk1LOkPL8Mkr5LdW",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_D_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFOk4mXG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["cLYNDGLhjTHHPMyP2-PSM",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_D_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxRxuEqWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["cLZppb1F-2abdaAc-xkqy",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_dust_trail_large_gray.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvW2MzrEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["cPaCceEl02ncBAVVTgjok",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_A_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4ApIRJlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["cQrq9Ao03i9y6jcUBNLJi",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtYE3RzUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["cToo8Y98NekRRyDo_Dt5G",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_impact_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6emQyEUDfT5pyNCaUruzhPtAJqb8Kj9mc1nl"],
  ["c_Esq-hjFD9VmSKHbicmG",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/heal3.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4DYdtElYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["cai1bIMH-YVAfXlReo8VJ",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_loop_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgEZNBlcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["cf-m_ilHRVKGiGlzMbMcC",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_violet_appear.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTrKUG65IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["ch9gDtk4J16JUY0eYws5H",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmUMLiyHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["clgBmt3czQD4EWqOI4HYJ",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmVbqBtHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["co2EFbKdwSymjEqSbK68u",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyaS0TgukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["ctzVCFeYxtkMWc6EulM4P",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEhpahdLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["cupA9MaW9oQC0t5gz0nfv",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_D_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJecq1HeyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["cvNv7MrivX9OunlE9alU8",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_small_brown.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0gry6RG2iOewJtjGzvNcmEX3TBnoSfMDZPH"],
  ["cxZQYdhSa8nBqd1L9C1_g",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJj1BCbX4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["d5HSFCYEci4LoUfaboDVF",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJp59VUFbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["d9YuYmvNz23GzXYgEXBVy",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_loop_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ24QNaynMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["d9fHJ2AMHa0NuyPruZCWm",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_A_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJr1w7WvhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["dAE4c5baAGtgMsHJJnTQ6",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe8OxdFyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["dAp4Eh7Q7W1RGDGEVd-N1",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2dL7bFnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["dBatQkc1Ts2ask5ZN-A3p",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_explosion_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJue65hCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8bI"],
  ["dCP37YfWXVseqKqhhj1f4",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu6VlrcCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["dD-sd9wKvp26_KcacFXle",52,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_magic_swirl_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhK5KLGMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["dL4byq2eTyrPxju4wkvkd",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJC1Ytwd26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["dRl99Ek56CWjbBMX4Mlw6",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjfmR84XzPI8f1v96qBot0Q3wsUp2nxu7SMbW"],
  ["dRumD__iB9CEa7i3RGZqo",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2382j6nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["dXOE-Tkda0ZlHhwzIPPxK",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWoh6O0vszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["dZHORmD0l0nKlOGahWtHC",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_B_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJo4b0UcZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["dZf3rZjlClqRImJRQ5vKF",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSHFXjD3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["d_2UuhATojAGmxQRDI_8P",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8njxSgkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["d_oUFcj9wKoCo-JMcsNSC",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_start_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXR9f1wqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["dd7Fiq-ctzjgtu9Y_7cuF",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUvlqCQMfUBdnwAX5LTajlNc4mrgzi0RJtqp"],
  ["diAZ-8m6PWEs8gc1-xxxF",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_A_small_rainbow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0fXEaTgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["dsejWk-LybaqHzmbIVpZI",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_D_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvZqX6eEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["dyqUyXlCygjLls7RQ80TG",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyoc56HukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["e-9bgbj_xmx3YEw7QioEA",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7ddRx4tXKPBOUWGyFuM4DlL1v5HNTZhkte0z"],
  ["e0xsqymDUvT9ic5HkesIM",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXInOgaqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["e29yVAIeDAg2r23C-ERXQ",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ173wAs6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["e410dHQnou9Pp-SHrbiNL",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_loop_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYFD6FnoOMAlNnPZ41ev6fCGcFK3hmjX9I8W7"],
  ["eA9q_27Rg3d1KU6MClYXd",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_C_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHr6Pl7QvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["eAUuxfUn8dq74gct8epKS",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnyy7zzmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["eHnR6U2rzKnY95B0HE_A6",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_C_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVoAhrtF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["eR3nIVL5D3nfeuLwkgbXh",21,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvfAm7vEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["eTayN9cmoImOhvj03PJKM",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1zebOVq6bo95WClq4K0wxZUmJcvThgdVenO3"],
  ["eV5Vc7vpGZtQeoY1YIDuN",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_skull_puff_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn6D6zdmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["eVCS71riVDclCQu8gJdvy",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_large_gray.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpv0rUxbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["eXoHV57wVHOydeiF1HRQZ",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/holy1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJworR2oT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["eXy9la13wbOQ0gcEUtfLl",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHPEAEoQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["e_7_hCw-NB4vC4jiItS4G",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwREzfFT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["eeqD2JiHr6y70cRJa65rz",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyzw4mEukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["efkE7a4uApZZz-R4Dc_sU",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_explosion_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeArXXhyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["egO_h-ITPXV0JCySGeVJ2",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuZAHl0CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["elKSFLEH5GlJrUT_SjynZ",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_impact_hit_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz1ESaxemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["ep-glVfh2tCMo6EZjuDes",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjyrIk04XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["epBidV5fKkGveF35QH-eY",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_small_rainbow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhBzEESMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["eq4zLCwJU7-VyV3fq7SPE",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyzO1PcukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["etCn4A9_5WoMsB8U3j-cj",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGEVW5QRfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["eycLCuNnwYuD-CW8Dw_xw",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_C_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH4xk7OMQvYURJhgs76VZtf9wxpMa13Cq0iOn"],
  ["f4uDOvFxCjeEEgzuzNHAV",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDUK5aTzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["f5j2oQE7uGJeA2fzy-Ndz",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_D_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeNfo69yV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["f9gYGxH-7pAlteJ9ZfQpF",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impact4.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ13O7lN6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["fBGNFFcambrVuM2uEwY5M",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuhV4OqemvaQu94EYJs8HpxVzofny6iPtbgC"],
  ["fD0mxljpbbvsuZ3IYU8y-",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAQep2LoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["fD4AvKUkxkhJkMfb8d3R4",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJX2u1YTqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["fKIdGjdJmjUzS5kyJqFxD",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_small_gray.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHT1B6ZQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["fKOcTvdT5bDKhgftDTDX9",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_D_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCzUxmY26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["fLqwdiVXpYNHjMs_kQdjt",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_stop_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbZkcxvsAtYUndMi56GkX19q0A4PzyeIloBrE"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["fMh4Eiz8dc5ho8k6-__jH",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJC7hnls26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["fRn1ofWsi9TGMqyYeN7KR",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyB6LF9ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["fRsQoBKcMCTVBbY9BTypL",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlvpLQCjhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
  ["fTWWJF7A1TNNZ2L6mlu5-",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSCNIv43jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["fVV7ldmAN9RPsVkvMDeLg",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6JZ26uDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["feE1UIOqXaftc_4UAcHDi",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_start_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYq88wrOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["fgMh_TB55qvESBYqY7i-y",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impact5.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH5eEzbQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["fiKbnOEFWq0MeAdVLgLRU",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6kAUQ7DfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["fiZwcDVHK6q64fKiwjbiw",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTFT4pB5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["fk1uiZe7sMFPVsSq1NPLF",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWn30rovszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["fnWF1hVgjGOUEpNOucn2p",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQoe6pejhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["fprb8me1AJGuLiajZtBhK",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWn24nLvszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["fsFt9OCaksDuJY42C60VY",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_power_up_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUEjCjGILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["fvCsZ8CQec7GLkdqmaA6-",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmYhyfLHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["fy2TQeU2_m_mC5ImYksWy",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_D_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuBaqJLCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["g1aunv10vwlzVQ2Z43N2Y",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCIMwcB26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["g7YPVUz6QqDNCzQf80l4k",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_loop_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJD6CQ5nzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["gAC9VGbYBjgRo7fYTXqri",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPxdRG1pKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["gAqRRave2P-s0VUXsNQYV",21,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_B_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrttbOQchuJPmdY8zI2ptZXAoEj1c6BMKvrQO"],
  ["gKDNNplDiH62hg1DYl9GT",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2PP8ssnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["gKsA8b37XprhUlszQsO_m",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_impact_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJU808U4ILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["gMLIeUhOgmAPzvsnVR5n0",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8aoIWrkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["gNNTbiZdlGBD4sCcfbwUf",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIvWVbSkxfOewksxBoS1HQCihpL7c42Ky9uUF"],
  ["gVMfvEPHt9SIhic374RGe",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1Ia0nb6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["gVcvJWAzhGo5ybg5lHUAo",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_C_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH0a7hFQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["g_shYomwqhQGs469en0jb",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaV32PKzYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQ"],
  ["gd79_kDUgnFkRRgRAZN1O",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz3nbf7emvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["ggDhHvLDPqkmuLqAJa7Za",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0SZIApG2iOewJtjGzvNcmEX3TBnoSfMDZPH"],
  ["ghWr3p8sXyI5BkSxODGSz",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ75Fc7nXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["giEnaK3Ar7Q1yZzyQs7Id",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_explosion_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlwaEETrWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["gjcKGQHdRbAwTCQONHun8",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_magic_spawn_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6EXfc7DfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["gk3-XYKFtvWto3lKzpLnh",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoYJPsNZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["gkYHdSzsHu",9,"https://utfs.io/f/Hzww9EQvYURJ0S3IOZsgrYldRWJcD6vE10SjNsXHeA9pVMfQ","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0S3IOZsgrYldRWJcD6vE10SjNsXHeA9pVMfQ"],
  ["gllFMlL5qhxRZqyZoTXlu",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HQFFCRnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b"],
  ["gm6rFVQw9ROUYGH4IoEx5",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_C_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPOO5SHqIOpAoLKbZ4nW9Rsil2V67yuFwQhq"],
  ["gmWaQxyvjHGaiT15kKa5q",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuiJXa8CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["gnS_FIfyBa7TskoRv7Us3",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIvNpNMlxfOewksxBoS1HQCihpL7c42Ky9uUF"],
  ["gqB-pOjhwB6Dew63YaW71",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_boost_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmcewrsHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["h3uBVOcPLlKV6pYT6yExr",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqsf3WadkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["h5A5a4N6-OewnhDx9n5KI",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbyuwD6AtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["h8mAPg3yfw38pgUQaYIrq",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_violet_loop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZO2gDVaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["hAp4FyPHagMLcdgOYEzo6",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQqeePEjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["hG6VHVZXVHhemDeUTRa3x",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeIX5GbyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["hGMIUITmD9wLEGZl3fW_B",29,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_D_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmlMN9u26OYrIJuNP1pvSyz29edFtKbngjRc"],
  ["hJEVX6w3uNbCPtAYFfsCG",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_small_brown.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWYwHMEvszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["hNrKjZrCKy9UEmG27p9CT",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0oztqZgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["hPqfI1DoNLOupyOHRkTdW",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_B_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdD1lvjP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["hRZreTaC2FxgT4d_FrsGw",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHJOqehQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["hTObPNIGZTRHJK0ngKLLH",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_stop_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZRtJdcaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["hXpLTj7fbGM23n8_jB9QS",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH4sLvUuQvYURJhgs76VZtf9wxpMa13Cq0iOn"],
  ["hZVw3UoYdMumbUoEZWoBo",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8FCTRckkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["hahu61GW0VUgxgqDKqb98",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrtIqpovhuJPmdY8zI2ptZXAoEj1c6BMKvrQO"],
  ["hbs7PYJf2w_qXXPVN7595",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJciXdJFSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["hicbqAFqtzXevH6l_R9qv",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJR3iEBH0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["hlG7JisszQTKycT2fvNYy",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4oCbjBlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["hmBQoKrcULGArDydDhKRD",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSk1yGfw3jWrEB7TyZlmpoAxMK5Qi16kNPVJu"],
  ["hoLyO4EC3zu0lFmDCfLoF",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJC4rzBT26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["hocJIxr4qtki2iM7dM5ms",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_impact_hit_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2yQcMJnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["hqdfQyEnT9iIWaVkg-oJc",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_warp_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHlLmJbQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["htVxVEmR5hVzO23PNiW16",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_magic_spawn_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVJfWkSF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["hu7lfFzR4pbijbheCj8iS",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_explosion_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJd1TAuzP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["hvYgA-bZKr4NSWjJSg5qG",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvy9VFPEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["i6vn7f3vDos1JRZJ7pOHh",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRbQ46x0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["iDfkib-MoMiXYuN1XQiNp",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwI8Sf9T2j854CWbaITZyegfXimvd7s16cO0h"],
  ["iDuyI5U3ozzQ3RVrmDBCM",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz6KL4SemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["iDv3rjj81rRgD10shRqSn",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDaWmgDzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["iEPJYJ4KbKe0quOuOQ0tN",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoYcD4SFZ9MPZpHJ7VliuEWDfATdxhv62SXnm"],
  ["iFx9EmobdqOoupygTefOB",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnFBQ7CmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["iIp3YOkCpv1vlNwYNAw8r",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZyf7JsaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["iKdEvXByWip6ePfYQqXc_",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJv28nQXEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["iLqRLcLWRaoWriTo7vEFM",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoY0vmWaZ9MPZpHJ7VliuEWDfATdxhv62SXnm"],
  ["iSnPwp8mbHQrhArBY2Smi",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCOSDug26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["iUzzPMHzD6M4UknYX9gxk",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_impact_hit_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ12UQue6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["iYQD7GaNRABHFnvMRRMvB",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVVO7fQF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["iafaoNjdVWqoA2D2MFg95",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGg1BJHxRfoVrha0LP4mAS5KM7wtiZbUNXJxd"],
  ["iddgZ4oE8suTDpZ7mr4uz",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvZXlmTEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["ifXjvMXDUndbhrg4L_Cfp",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_B_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOiWZApVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["ii2TiYXd7BKHh9f92PrIj",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_A_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnz5b24mojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["iiMgswO452VElGCMgIPW0",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0zVP0LG2iOewJtjGzvNcmEX3TBnoSfMDZPH"],
  ["ikQxHwC5ykDTNP-RKdm-q",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0SudKYxgrYldRWJcD6vE10SjNsXHeA9pVMfQ"],
  ["inDRcdvSKDEPz2VaQPS0x",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_power_up_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXtpK6QqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["inzW2Jj-c5vDVk0LFDXVJ",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy939WWukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["iqVsy2mM7wU2m8D6qASrL",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxz07B9WZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["ir_W1kMJ7xss_IM7yRNAI",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_dust_trail_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2bsY75nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["irqIQ05LQmvwdvQ-uzBym",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSkelaCW3jWrEB7TyZlmpoAxMK5Qi16kNPVJu"],
  ["itl11Zo0ndfKaDWlev1oE",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_small_gray.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuAGnPZCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["ivKSbUV4eQUzWjet9fPxB",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_violet_loop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe4qeDNyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["ixXeBOjC6aDjJJ9bRgV9n",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJynePYDukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["ixjQiLLpH3pUZhmmUMnmO",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzspcsUemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["iyIk8k6_KvQYv_0-Vp9sd",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQQfBo5mojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["j6iplL2gDpHz6KPxTyzDY",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_blue_pop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUTzeODMfUBdnwAX5LTajlNc4mrgzi0RJtqp"],
  ["j6lnmLPzSk59z5YZ53MCF",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzfPQBwemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["j78zAxZLrWPlxoJAfTO7_",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/earth3.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ39KuMLj8pYHJX5rdkUTfOKtvu2eGIELmSWqB"],
  ["j9pwsSnbb05URNhhi4umJ",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_skull_puff_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnSescnmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["jDWpYcoEmmTptMEYQecfA",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCId3FR26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["jE80DuW7i7tumpjJAnVAY",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEFNwA7LfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["jFaf0SrIGt-aK9rdglRrW",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJv6ySOAEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["jHIPXA-UavKwGSbPCE71h",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbsncfaAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["jLZeslXsMgDpjqJJC_aOc",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg3utpDycU9cpECTimBdjaqbNn7vQsxGR1wLk"],
  ["jLewgOzb6ITcYgyLk1KE-",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_white_appear.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpgHkNabKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["jLfvy_7WpbFhoJ8pNdP-M",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_C_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQQ1i13mojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["jQnuO2mVV91GqZP5XoiOP",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyBb4ccukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["jSSblSVfSIiHPiRu0HHzP",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_C_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHRV95YQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["jUOtvtS-e98NEB2ZMYezW",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQkn6h0jhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["jVi0tvIUqpcFrz-nSDwuU",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJS0ybNc3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["jWIg3MoGebbLDQfqKssL6",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_A_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJR5D7e60udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["jXqiVp07CLm_prsphIsat",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzQUJ1FemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["jY-3EiF1apLBx61bjM2b9",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQitybVjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["jY7URE2PPTXS0n6ad7XrP",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdHKu8aP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["jbQrIvUf1c_gcdt0DyHmO",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPT3N85pKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["jdrkR9yFMFOKDuRZstWCV",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJv52TAsEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["jnNrG_CHYVL1G30mbvoTn",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_white_loop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzlHCJvemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["jpLbFEuzabhs88HwEF1Ua",22,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_lightning_aura_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJS9gr8x3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["jqwh2NBOMajt7sCz8qgWc",22,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_lightning_aura_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6p2CVuDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["jsLSAzSd9o-mHFsSXQDMD",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnKYX6OmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["k8J4ic-KEz9ewEq1gAszr",4,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/wind1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJx671OeWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["kAc_SRzh6lJiqBfo6BO2h",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy3oio1ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["kEeLmRc3-hXUZN4uHVz4-",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_loop_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtuDnEbUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["kEjxddGWqgOGpl_uICfYh",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJX1FbbdqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["kGmmQ6LDc34atR624pvLx",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrtJFQ0ehuJPmdY8zI2ptZXAoEj1c6BMKvrQO"],
  ["kKl1Qm-GFkm3N5s6vlRR-",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_impact_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2hG4LnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8C"],
  ["kWi59zETzaiVWu0C1cJaK",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmuUeWXHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["kXQkFHGpC1e1INStIHSWv",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_warp_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhiOqPCMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["kXUr-01cpvlCZKZV55P_w",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyyQxb9ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["kXjH0nUlZ87LfeKInQikv",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCjhzt326OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["k_v8S940mbAJmQSShxR2i",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJutvhE6CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["kdYZQhxXm5DjZ-YsEuOmc",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6svKZqDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["kdvdOt7nGUZp1f9T_zQsA",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH3plVsQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["kgFq64wYG1FINois0EfbG",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ5T9yijhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["kgepQmgNTpqvzMukm2I8G",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_D_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2BCxKbnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["kjVgeKi9GLg7aLSfKsNWu",4,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fire1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJa1GATCYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["kkDSr6Jqkl9jKjrSA-RA1",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFcKXjjG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["kkUu5LC495P732sF35E1j",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_loop_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUdQnaeILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["kmqmVVocdnU1XWBkSLh37",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcsuLWfSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["kp3RWR3weUOU_Irw_otPh",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHwgrIdQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["kqjNMTpn9ohyMSGGygwxd",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAaSwgvloZUC4muiGcQNzjfEndY5y1w20B8hT"],
  ["kt1mTHmvxjhmrBDc3uRNO",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_electric_burst_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCQA5qZyV3OvUJQExAi0bGoIZDF74LqSnHRd"],
  ["ktqNrRhQsxfiZCYKDoJVW",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_splatter_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjIIwoaHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["kubM16JlDV-6j2zX7lByJ",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuuyB29CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["kvUnBEXiDFYOXHqlptf06",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_explosion_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJecT5sYyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["kwNt3w9-u346W063saf1r",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrlQHDchuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["kzJeoEdgmKLK_pu9Bd23D",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOaECayVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["l0BUm0LfRzTgWt2zzbbDs",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmQSLek26OYrIJuNP1pvSyz29edFtKbngjRc"],
  ["l0j46OPREAM5sXrFYqRmx",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzIAfhaemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["l4HLnGdcQ9PUhnvu0hXK1",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bite1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPgukulqIOpAoLKbZ4nW9Rsil2V67yuFwQhq"],
  ["l5OD1pjjXQniBig0H6MY4",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_C_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwB4bDJT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["l5uDxTDi5q8yXEQ5_-wGq",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoz6AV6Z9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["l7VMVyKcyJzGDarZOltSq",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_splatter_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0Bn1BPG2iOewJtjGzvNcmEX3TBnoSfMDZPH"],
  ["l8VABFycnA3oABXoXVKWr",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy9FlxiukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["lA0QpKsgjMnDnsG0Jppf8",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvfLiM9iEmSnXwslYEpV1yOeNL8gMtqhjPdf3"],
  ["lFlZ7dqGCOI-H8TgqPGlK",22,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_lightning_aura_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ19eeaY6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["lGNff6Yx2jizCH6O9Ejvq",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJD26VxmzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["lGosGhceq8kfoYZi1MnV_",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ47KrB2lYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["lJAxHQxsctxkgd49ni86r",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1VlQ2W6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["lMgw-U1ReQbE0rkcXLF42",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmXLqJ4HE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["lPgg-JCMZEkFCnCkKnybS",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_orange_loop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwiR83nT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["lUnZFPAvCD2qeh6a6JAm-",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVHzhlHF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["lVtSNRazfTV0-Gc4__NO0",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4hWyRz9lYIif5CL8BKvMsOh2ZnmS7yHt0jTD"],
  ["l_P72jnBT5-iUZpmswmz2",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/wind2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJquzZlVdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["laI3MzrP4QTU8VamzoKe7",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_large_brown.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6KIm0KDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["lbigS62qkfIxKd5U4P6jN",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeqqpswyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["ligJO323mBJezZsA2FgAX",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2b4LZYnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["ljbJgJl0HwGRCaNKRqXc1",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7glujZXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["llEM8YNyiSBGfpx5wsec9",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_boost_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy6TkUfukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["lsumrRKvBtNh8QDjEY0sM",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqcX8DCdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["ltfldxXpDq4uXqrUBGVUd",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0UFxKmgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["ltvA3f18uax4I2dCvaiFC",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunMp34NCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8"],
  ["lvkfPnlqjv4oUZTpt3D7m",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyUdc8cukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["lwt2PphyFw8meTyOPcWGF",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_loop_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYFKwYtJOMAlNnPZ41ev6fCGcFK3hmjX9I8W7"],
  ["lyMbmH2c6Mc-n31sruJY8",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_stop_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3vluGw8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["lyVLt6sqgviF8ZABrF7A-",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_explosion_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdbF6IUUP62PI3ciLaYzgVX8FopBADxSrGmvQ"],
  ["m26gBFLkZEe1pluG0s-YC",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2pg3oSnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["m4vB-qDWibxOy3dlpBDB1",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJt9RV4FUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["m6MO8pi8ihxm9CTF0E-wS",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaVKsL0WYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQ"],
  ["m8UqcBbodM5_sQ1qUjmw5",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_B_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJA6H1YBoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["mAmRc6Q3SlD7jqX_6-ShX",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_bite_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCsyv7W26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["mBfnPGOvKZDaQzTzEjM1_",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_C_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxzHfonWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["mCXJcPwIhwm3GfdCvNnq1",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGeq4WURfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["mCw91RZU9wLRxdXwlEkd6",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_explosion_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ0taWHjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["mDiNfxkACN2zE49qj2Wfn",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZkUd66aYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["mFRqt8RxUUqOgzEq0z7h5",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaaDxAyYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["mIxz5e5knWO5aRk-vEj4P",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdKbisOP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["mKpds7zTHUIhTrFTbfbP2",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6eyu2fMDfT5pyNCaUruzhPtAJqb8Kj9mc1nl"],
  ["mPyHE7hqcSUmGvm93Fius",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_magic_spawn_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwfguejT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["mQhUQvCB-mbX-zuUrqPTG",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTLSjm45IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["mUtpeEu3FMc2siV8jVUtd",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJl1l13srWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["mVdZQ7Rq8SrjWNjc_NQsx",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwZwKAUT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["mWcmb4_A1wLfaIuRsXbya",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_power_up_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEV0K3ALfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["mYAxSLwqxUjxPPOKwKiSr",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwkVUF2T2j854CWbaITZyegfXimvd7s16cO0h"],
  ["m_YF2hZOR7fSPUFNtQHiI",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHMKeKCQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["mc8BZo3z4mIxpWeIY6Ipd",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_magic_spawn_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2UPgQ7nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["mdNaJl1RePjcgM8MUHWM-",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMOTldHtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["mefxTlGnwd9xYLkmU8Svv",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmzBXLMHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["mew6iNOdE95ZvH5S8gpki",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyDiyyJukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["mic9M5endKu9xCSwdMgre",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3r3BGf8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["ml533UJ5JNalNJLGr9rgW",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOv95AiVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["mnI8gQDeuqBR5fsUqm8MG",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzUxKHIemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["moHod84wuyVszqOneYS0C",52,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_magic_swirl_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGllaOARfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["mqu8FxLpbLHqiAt5Fzyzg",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJa4cdL3YYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["mtJ7dugbeWxbERhOXxKhc",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/holy2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZOcZyQQaYQrBIUTu69nkMxWmS4ah0O7LVCp8"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["mv1S6BxqOTEHPj6hHXIEp",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_start_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTcZ8jk5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["nEmdOttu57_ZzPcqcfYHq",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_start_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwUPvNlT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["nG4lDDw8HLBTEeMtAe3ZY",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIvW5Ke7xfOewksxBoS1HQCihpL7c42Ky9uUF"],
  ["nRtCaWqm-kSCg0SjuHaS6",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhZY3tlMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["nSReXoBkXviU04FuSu8vw",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqzPSxIdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["nYV6y-bSieYcT2uJTjm8s",22,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_lightning_aura_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDVclSfzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["nZf8OQBUq9oYfNOY9yhyZ",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbi3DftAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["nawIvFAHFaJnDLZjHr8d_",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw3PxEqT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["ne27aT0cle0CirMDqNke0",21,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmrTdY126OYrIJuNP1pvSyz29edFtKbngjRc"],
  ["njBzdQ3O-dtEbek1d6JmK",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2WiAdBnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["njiJov6t_sj2G2f3hgX-f",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_start_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunm7aYlCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8"],
  ["nli7BPIUefw6eBaxBcqwx",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_orange_appear.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7mU4ZgXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["nncUty9e8XIXL1ZZ_Sa8Z",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyNJmQwukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["no214qgo2gXBQNq8wvD2B",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJd6esNHP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["nq1SdWorlDTKCaRAqEGc_",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1Hyrbh6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["nreflBI2RdxCBtzy1TZQn",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjtDTlKHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["nseqXlK7E7x7FZ5PROgPP",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZ9zSctaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["nyt2e5ne6g8h5gxq7BDfT",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuHxFmxCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["o-VBX8FR7YPfkNZ3SSG21",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2IRVrwukVH2MI5Lo4ehEfAXvZdcmtWqPg7r"],
  ["o6RawjDli498PkzcPvyQl",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpo8W4FcbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75"],
  ["o7OZjzCesfwdgw6PsE1eg",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVvnjA7F2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["o9NGn-MEZ4Vn66aSmjsc8",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqpaFCeUdkOZgJQ8mGRcdx3SsWvPelyYFTt5V"],
  ["oBTYyX6fd7rFn_jVVNdI5",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeB7OpHyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["oNK6Txp-j-uY2J7vli1a7",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_splatter_large_gray.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUV8rxnILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["oOK-GtaJHgl5xhOQLpYyo",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_B_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeGGVhQyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["oPghBA_jkO0dVufQPC_3g",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_D_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEveG3sLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["oTVUlWdJ5jIyHOCch5ylh",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_C_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeB5VxUyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["oTf9pcZWZGT-GqE7GrsWt",35,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_cure_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJY2FrgqOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["oWUdAfJ6uDEtkP_3SdLRD",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqpZ5BXOdkOZgJQ8mGRcdx3SsWvPelyYFTt5V"],
  ["ode4A_2y7gdBPOmYmsanf",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5mY8cw797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["oh4kVNrAwF",4,"https://utfs.io/f/Hzww9EQvYURJ6SgxSJDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6SgxSJDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["oiZBXBgje1Mhde2HIbeck",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_orange_loop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRHVFm10udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["opDY3fQDUK-dzsRw8M2xD",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJX9ijBCqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["ot2rOtuhjXg-TookhLv18",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzUM9yjemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["ou0tAJT03psCLIXj9aYFJ",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAJ9yJkoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["p36ah8LUt446-9juLI2Sr",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjzeOgH4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["p595j7trs19tfkKiDr0fq",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz8R4uUemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["p6BAKp9V4SwVR7YR3RyDn",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYInRsFOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["p8NNGCjGvLAihQ1MkpZ4-",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWt6rD1vszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["p9V__1tgbD7oma_QSfhN6",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/explosion2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMYST9qtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["pAkL67Jb9tqtIfaCeJ47I",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_blue_pop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXsk9tpqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["pB68ETpDRDQ-sfgTl06cX",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyajgQxukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["pBP6qYge7EI5HjtJGHq5T",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJY5XJ4nOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["pDN-U8YA7JWgEIcDVEf2r",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_stop_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDg8KpLzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["pMukqNJruPNdUcsCxb1_y",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnzI8sumojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["pNz_SvJH6tskMNS0H5eAa",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_D_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdIYLuHP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["pOqRB0MTS21Jyru8fvvtV",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgov3JZcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["pQM_fDvsgic41lLzK8dPj",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_power_up_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSD6PvT3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["pVAHigoi0Nhj8t_t-Wfpy",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_D_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg3CI7nMcU9cpECTimBdjaqbNn7vQsxGR1wLk"],
  ["pVFofQCTq24T_b0gI4Al_",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnZZrLLmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["pVgX9q5IDMAUG7ZlQ_q1R",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_splatter_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIpMSoYxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["pZ_p6ko5J8qc4h9x3lUGf",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHHNIzTQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["pd0ZiM5FzSRYZXWS6momn",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXVtk4pqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["pepTUCEzgvgSEK0-fCOoS",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUWEm3CSILCIhwPniJ69VxpvAbTDWkOyGzS8r"],
  ["pgXDUQCqOgm73ckOWo4zp",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg3zEzJlcU9cpECTimBdjaqbNn7vQsxGR1wLk"],
  ["pjgQiOnqo5Ff2AoriEFB3",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQq36dhjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["pjuuZ3pH5XkrBwV97eOmv",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_small_brown.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw7ZFI0LT2j854CWbaITZyegfXimvd7s16cO0"],
  ["plKHYPjNP794c0xDsAHKp",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_C_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy22BYnrukVH2MI5Lo4ehEfAXvZdcmtWqPg7r"],
  ["pmNh4Cu-DMSX5NWT1QdpG",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_electric_burst_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyqMD1bukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["pqYNIQ912yWTAYJIjOM0X",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFxNPxIG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["prkPPaXBvT50ihqZ0f-6H",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXAPCKpqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["pwQFCs6i6iIDQHZ7eGgXo",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaqqExEYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["q1l2ZF3oti8NrkDpRO_cf",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ70C34GXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["q4IWzjEBK5vCU0lircPWy",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCunE4T26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["q5npdEpBwStFw1Vr4_3c2",21,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_B_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGbWxBBRfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["qDWn56SYA9dqkWBvJSHdj",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fire3.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQnLcsljhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["qG0CCLfACfVfpPD3YIDu8",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDKbR4VzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["qJGJ9Vn5qk9iVYtQi980W",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_A_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4hfFOxBlYIif5CL8BKvMsOh2ZnmS7yHt0jTD"],
  ["qJGVHu7OcTQlwUz9E0zCR",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy1U6GpukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["qKQlZYiRsEGs-kl5QKM4e",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/heal5.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTSi2tX5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["qKwpMNyRX78AQRjOsKiNj",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_explosion_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtjmgv9UYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["qQ_MsRnAInWWjj6VotLzZ",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_D_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZI8prLaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["qStNemxDKsBFaOcLowplK",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJa3XchTYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["qUPh4GxygkjuFmVbIpdL1",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZOS6EYZaYQrBIUTu69nkMxWmS4ah0O7LVCp8"],
  ["qXH2eFR6qz_QvDa6fojWN",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8ZFe70kkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["qXk_pffWaR_sONrpJ2KcM",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRQOe5y0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["q_ZDUpuNcq-f2lsOv2gZk",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_C_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnp8A7LmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["qbgqszPpPTlSlpAds6xcg",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIvHYd9xfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["qbrL83Yk-8GejsKVRhAmo",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_C_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6RRYsADfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["qecsBNz8XAix5C9su76QA",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/ice4.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxrF5cdWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["qfWcm3F0rTw_mWG0dgjlM",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8pUVdVkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["qnb8psKw0UtHje4w8AaT-",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_smoke_bomb_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXSZOVbqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["qsPF-bjFyaHXkTaVIoFtf",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrPnlmNhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["qsXUU3uWdpxb9Yb-e5X2g",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQn02abjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["qtxfdALnrDYBIWmqIxtCO",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz8jrHOemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["qzqpFFa3DliWAjK1Vm4mm",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyrSOq1ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["r3xjIYWsTkiAkgRtlSS_5",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_explosion_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyGvvTaukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["r615T919LbDjyyiOCSecY",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy0hYF6ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["r6wd6GqpaqbVAOQZAwTaA",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_large_gray.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMmKPOKtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["r7AQ5DyqjoJXRwMSU7PeO",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1IEVVD6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["rFwumNtUBXqTkdVUc2ilt",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_bite_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSkymixO3jWrEB7TyZlmpoAxMK5Qi16kNPVJu"],
  ["rHB9Y4yqCQT7GjYXM6N7V",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_A_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIZzOSOxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["rHkJbN4YtLGwpeFvffGDh",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_warp_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmDLUTpHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["rHmjaiME1f0AcB_awANl4",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDxKoRJzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["rL2QmEUfUiFvbWIl7KiKq",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrtUVOrDhuJPmdY8zI2ptZXAoEj1c6BMKvrQO"],
  ["rMkRJIPToBeSvf5gO7lYx",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_explosion_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXFgTAqIOpAoLKbZ4nW9Rsil2V67yuFwQhqvt"],
  ["rPcTeym52Hu1_v-LZs_GH",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH4jmizaQvYURJhgs76VZtf9wxpMa13Cq0iOn"],
  ["rQOpMWhD3eiza1-6-61o8",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_C_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQZIceSjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["rUuwLHIio8l-lFqd7ask4",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnbRaSXmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["rVDPLuL5jF3RrZQKf5k1U",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPKAuc4pKeUGyX2kj6u45AOQiSa1zYH0mqZoc"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["rXMiJO4pveslwF2YcOEg8",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlW03rjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["re4P1TqEXbfs5rCZOz67m",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_zap_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMJ1hgsrWYxAsuC7ofQn9pM45OD0ERqkdBXJ"],
  ["red8g2rqtjmAVSFjqKDjs",35,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_cure_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaVO1F0OYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQ"],
  ["rkHseQazV--7yhAJZGTJ7",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_D_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUAae7ILCIhwPniJ69VxpvAbTDWkOyGzS8rMR"],
  ["rn8My9CVoVg0U7h3OfoVH",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAF7c7lpKeUGyX2kj6u45AOQiSa1zYH0mqZo"],
  ["rsKeOs90LJMt-6nYiiOgF",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtAE3qSUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["rwnrUthuLGcVz49pe1cZd",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_C_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaiJubKYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["rywW8jc_H1VcGmneJvTW2",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmKybvxHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["s1kR6LKhZKM7RdtUTTLEa",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmhkVUG26OYrIJuNP1pvSyz29edFtKbngjRc"],
  ["s6mhYyTux2pKd2I-JCwtQ",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqpAF7ErdkOZgJQ8mGRcdx3SsWvPelyYFTt5V"],
  ["s7XDbCD7RJotOSGIhKHyL",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_explosion_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVjffnhF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["sC7pwHWjroM8WAQK8iCf0",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_small_gray.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4vsciolYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["sCCG2XYKY87SUi3wkXi2N",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_splatter_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMIv13pEtsO4cexqW2RDgkE3zZbNXSFGitmna"],
  ["sEXYRpF03sGakzjuRgDxw",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_D_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRccyIdT0udmODoNtpa0FMcwI4k2Eq7nJhyvj"],
  ["sIeKkx878Rke4myKHgeb-",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMrSduntsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["sNp481qtRC0UK2oATn_wy",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc0d8DYSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["sOqtVxVrorNTSA_M5F32L",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzJl3E0emvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["sP8j4qndSyAphrQy06wCr",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJb7NgYtAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["sPiB7pczxpakdTkm29mXt",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDyOPxuzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["sQF7VkKnyaGj3IOwx7gxb",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_start_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjrvNYqz4XzPI8f1v96qBot0Q3wsUp2nxu7SM"],
  ["sRO-9txoICB5M63Lcmx2F",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3WVUMU8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["sRfM9s_1eqdYifk7nkmsw",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTX7CyZ15IU29dZYJPoOKSh5vmlqatMub3Eig"],
  ["sSlZJkBXcfcCziee7kj9Q",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_B_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHSkqkSQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["sTBV_uuRfIFwAp10qWAfh",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHvyipxQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["sZvaKUQXMl8wWLK6WKkzE",22,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_lightning_aura_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpWzhcCbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["sctgmwujhZuYoCSmXVXwL",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_bite_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe1me2vyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["sesv6wUyw3oU1U4yghG1P",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/smoke3.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJC4qNs126OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["sjSLLspQl_EeFiCAg6BaN",29,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_D_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTWYKtN5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["slqGBhU_PaBun-OkhCaRj",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1RXWeL6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["smTLnfRjztZB2M83d9Suu",50,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_ice_spell_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdbOJAtfP62PI3ciLaYzgVX8FopBADxSrGmvQ"],
  ["snyH7q6RHYJS2bA42uiff",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqm5YROdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["ssf5Ovfys_w0CVGQ7YG2v",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeetflYyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["stwwGu1oC4VGUf8ARhX7n",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_A_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCqqjLF26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["swGk1pzCA5bent9muPsci",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdFCaU6P62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["swplsR0lZmk8-9AJ0vyGq",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzRjcumemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["sz_oubzXlon7faR5pt5Wi",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaVcLxbUYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQ"],
  ["t-KzW8Dn6nMh2u_xdwcuk",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/holy3.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJA2g3XsoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["t3QEXuJCzTpQ_O4fzyEHx",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIsTOqQxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["t3lvzseLQb3d8ySa8hMqJ",21,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJM8S7E0tsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["t3ySwOSClyJQVIpfiLoU_",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_stop_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMaxiJPtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["t5qAOu_o8pnmDRaolrpOx",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_skull_puff_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZnBTCPaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["t7lzeGc5AITqn8gjzpBk9",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_start_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlIS3uRjhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
  ["t8Da8w7fiMex0cFHMI4DB",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwCkEWdT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["tAd8lhtER-PqcBj-9CPGV",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHwvYlcQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["tC7HPl-pwtxkb-q0Jhy15",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDNQ8GhzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["tDYe5bw9-k_EdrnNcslKK",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJII5u2TxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["tElxJCAC8hl6BTis_woGF",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAamLuSpKeUGyX2kj6u45AOQiSa1zYH0mqZo"],
  ["tF7xaqeBl6F8vGulgm0sr",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCQK519yV3OvUJQExAi0bGoIZDF74LqSnHRd"],
  ["tGL7v6l2l0G6CymGeNAxL",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIzpB18xfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["tGuex7TqTmueBl42RJIJi",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzK3A7xemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["tJuof2N5Kqh2nJm-NF5Hb",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_start_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1VsV906bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["tKBMZzveZQFw6n8dpriDH",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_boost_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpON2zNbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["tKTgyoiZ31_ju7URKgTx7",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7uVkExXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["tKsH2_OX98-KQh8xGcHKm",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_yellow_pop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZN7RjAaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["tOjpRrxDqMR9WmahwlDTG",22,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_lightning_aura_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjoI3gb4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["tPtnn5yJ_Lr6Vf1esWy9y",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcwptKbSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["tWbyTMx_dnzBq9zEh7Cwt",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZO3rkptaYQrBIUTu69nkMxWmS4ah0O7LVCp8"],
  ["tXRaJGOZbqTzTStkDDx5-",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ7cOcFjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["tcHqnVKI7XhwVjn2Xs-vJ",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/earth1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyn9C9HukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["tdMrVdfS9Q9qBae6JGS8v",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcqKLt2SnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["thgdmt6fs3Zv8MUIXFnAo",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoexqyaZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["tisFX_0dxS5j_nSfmwrz1",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzjlJL5emvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["toh_SQBrGeSaeBmTXVM0O",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_D_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg3Cg7UKcU9cpECTimBdjaqbNn7vQsxGR1wLk"],
  ["tpxpCF6LaLFo0qRQAHwsk",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyz5jH1ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["tvhyfwQndE1SDji1accFG",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCUDS55yV3OvUJQExAi0bGoIZDF74LqSnHRd"],
  ["twxWXpyrAe9N3HtQW_JRv",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWeijM6vszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["tyok06wQt6dyFBlPU_cCb",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_claw_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeHdN24yV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["u01Uho3klm3jQAfxnA_Sm",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwMHXbFT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["u0KXaziIdz011UEsFMmIn",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6OAbUTDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["u492aAFRGA1HWFt3O88ee",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_D_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJA2GKpEoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["u6Hd04OzpJlk8zEffmYKd",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHAcGjFQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["u7fC_4sLNSj5uQT5gA9cX",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1zQ102y6bo95WClq4K0wxZUmJcvThgdVenO3"],
  ["u8eGtrrUNm5AJUaCuUEgk",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQMGeTrmojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["u91UI88wzbecloDjf5Sdu",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_start_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVqthkZF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["uBhZi4kuCHHRlP9ER_iB6",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEqN5DyLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["uCvIY38a8iJjOmINIdO-o",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_explosion_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQWOgMEmojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["uDBExID8LDnaDYIS2KWRw",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQTVpJCjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["uDgsJpAd7PW-5jL3qH0PL",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_green_pop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmZlnvtHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["uJ-o8KiVzsACNfCnA8hhx",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_ice_burst_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuTi1DFCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["uKOrizHVA2f4I-1RysGCw",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1JGOyp6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["uKPRrlyk-S0iJTkooA4z3",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_C_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qZCx4h797jl4ubX8xrRqTZasyMp2WA5eLGU"],
  ["uLNPezDmnfR6srgJjDuE3",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTRAx0n5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["uVo0p8Yp1SPokqWeny6f8",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_A_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQJ1ECPjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["uWYKGKTLG80u1vVAWfbZ1",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4hrj8IvlYIif5CL8BKvMsOh2ZnmS7yHt0jTD"],
  ["u_I035xTA1DW__mMl9yhD",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_start_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJansJnsYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["uddMXAKBzDco_yK6JGUsU",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPB26k0pKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["ugRJNSRNfk5mkm18BAxPm",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_start_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnLWhwJmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["uhT10Uw5olpR-KdJGtU7e",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCE7Rff26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["uoCD3XaB2K24MAhoENkfq",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_A_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTJXSXP5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["uoXCDWhxI6ywELex_cahE",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_impact_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIvN1mPhxfOewksxBoS1HQCihpL7c42Ky9uUF"],
  ["uuO5UGNydeYmx3_tWRZrH",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_electric_burst_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVTcRwWF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["uvI8v_0IJn82fYAFAwTt6",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_D_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUWLSw4uILCIhwPniJ69VxpvAbTDWkOyGzS8r"],
  ["uw91_5exYiR3j3GaecCrH",35,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_cure_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyKjKO1ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["uyMLpDKK0NylCzBPwLXyW",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_end_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJO2bmylVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["v898YpiXBdXEBgsEVfn2k",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMigFNLrWYxAsuC7ofQn9pM45OD0ERqkdBXJ"],
  ["v8PF6BFZTLE-VgQycZitO",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_warp_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnLCyvrmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["v94QAQ-dSn0z99krvB-_7",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjTjwhN4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["vFNETWNCs5fkOpfigd66U",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2LD1PmnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["vG4ejSoIXeD_mthTweCsr",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJogpYkkZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["vSLC_9o1jJz6w3IPDBG9w",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_C_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5VDNON797jl4ubX8xrRqTZasyMp2WA5eLGUP"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["vSwkDv6TaGpNd1QVYHbsN",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoAz0zTZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["vVTn7vxxgaX6pU8pcsjAX",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7dbT5GxXKPBOUWGyFuM4DlL1v5HNTZhkte0z"],
  ["vWw8rBufuOquHg6onFFTI",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaq2xv6YYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["vXXRLCgFro3qFl8WwwK4g",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_loop_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6Hyp3CDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["vZFQ9Z7NkzGsjIZj7VOB8",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_C_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCgT4Ux26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["vnkiUJvLWYmn5c8hFDn4z",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_skull_puff_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2DXRAUnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["vs3m0wql2rkew8D--m--5",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTx33YQ5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["vtaon-5XK9Ga8Mo2amK--",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_C_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyl3n7dukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["vwC7HPL-Gb79rNP4KU9ak",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUTNIbCMfUBdnwAX5LTajlNc4mrgzi0RJtqp"],
  ["vx_MnEDs_9EsB2iAO1DUN",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_C_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZFre5HaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["vy0xZWVoA3WKR46MTymbX",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_large_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxhxOO0WZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["w-0Aczg2zU_sVVSYlZH6Z",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_C_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4hW4aIilYIif5CL8BKvMsOh2ZnmS7yHt0jTD"],
  ["w0Pz0vwhSYGFop7bowdtI",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_power_up_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZeKJMKaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["w4Xmqjh3AIzEmuH2j9T3H",24,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_loop_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTrsBMI5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["w5qnajMhCWETexYZsjKN1",26,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_electricity_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZBnimyaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["w6bBivko-UfWSv-GZ1s9X",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgxjeUXcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["w9Rqr4slwskzPOzBIRrCY",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_claw_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqppght5dkOZgJQ8mGRcdx3SsWvPelyYFTt5V"],
  ["wAqo2RbRhCZ0DPWZ75oTg",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/darkness2.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoBNg9XZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["wDj9SuvCUwV01DM23HvLy",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeU8WH7yV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["wFCetDEA6MpqlvbkHSwOg",27,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_shatter_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjrfau2E4XzPI8f1v96qBot0Q3wsUp2nxu7SM"],
  ["wKgJ4SBZUlJutYvhs2y-P",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/earth4.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbiXxvdAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["wS8GyOHdTbn7taO-LTdWm",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXS0EwSqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["wVN4SX_ui_he_Q9KmhAq4",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunrkpG9CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8"],
  ["wWHKbyT8UlaoqxyV1dvmo",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_large_white_pop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUJvrVxILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["wWLQ5WGmdsfEu7R8I2_8p",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqMUjZRdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["wYfnmJ1dKRHoFjA_5UYA1",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_A_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdJGDX1P62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["waNqQPwP8YnAWZowPjPZ_",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVHCLrCF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["wdOLl8494qC5hBQyinJcI",29,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_D_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRKam5m0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["wduI-wKf4_XYBjrLOJL_I",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDTW0iHzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["wfsiFdgzHM5ltEOgazmcl",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_A_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVIwp5LF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["wgsmA4YBbWBgnI5gPLotT",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_D_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIoC9zGxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["wiq6uaGGr5mFoiE7bLzDb",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_warp_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHW7nW8QvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["wkaXSl3Wl8zlCIDcS7OOX",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_cinematic_impact_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF4hFsQG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["wrdhP0xbTLylpiMVRIM3_",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuHt7qrCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["ws9ysfiKyouWOXH7-Vr_J",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_skull_puff_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ5mbG2jhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["wvcVq6gl3tS90ATFdZV9S",13,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_B_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQkt5mzjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["wwrpz2v69a2pJZNN2abAD",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_impact_shock_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qoW1YL797jl4ubX8xrRqTZasyMp2WA5eLGU"],
  ["wyjfWgLDkZZEexuW80Oz9",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqpgFQ91dkOZgJQ8mGRcdx3SsWvPelyYFTt5V"],
  ["wynVzcKMI6Vb5Cg-1pjru",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_toon_impact_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2xsMp6ukVH2MI5Lo4ehEfAXvZdcmtWqPg7r"],
  ["x-ROcQ3eaPiqkTDtA1ev2",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_toon_impact_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyDMFBfukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["x1K2egr1oIvP2k-NKyWwz",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_bite_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmm4SNjHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["x3Lq-LoW7XLnVA5WR5GyK",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDotMrhzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["x6xHxoim9jkz4fPH9Y4lx",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF01NpJFG2iOewJtjGzvNcmEX3TBnoSfMDZPH"],
  ["x8_XbQf-A5-inM_B1rFzJ",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_start_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3XVcM78pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["x9gUN3KPbha9Y6NCBEBsR",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIHJQ58xfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["xK5BDZ4ta1QK4LolnXIVc",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_small_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUDvLruILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["xL0lSICCbVHVZsGHxtW-7",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_absorb_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpdQ6ZCbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["xLjsmmuU9g6U8NHo1Z_pU",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_loop_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7TCu9pXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["xOVfMR3QMUk_dX4Gb-4Mx",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impact1.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUEhwNOILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["xQzYv8YMIf3poiiSPFOZ4",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_dust_impact_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtAs8d9UYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["xRtFRlZX2tjVWkwnZYyoZ",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_C_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMVoCVdtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["xU2wvJ3mBEKW3PIeh4t08",18,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_A_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1zCr7gL6bo95WClq4K0wxZUmJcvThgdVenO3"],
  ["xZgD9qZQVyMRykIYYAQR_",21,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_puff_B_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZcnPixaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["x_0kL8WfKIy115YOAO7yi",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_C_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuaYuzCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8bI"],
  ["xfhgfgym8LX0n2uPUGa76",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeND8voyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["xil_kS1Bdkj0gtSws2k2j",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_scifi_impact_B_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ73N9rCXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["xjI7CdR5VJ37c7H1fUJ18",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_C_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJp8aKBPbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["xkNB53gUNtlulsojzfk5A",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_splatter_large_black.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTWUMKJ5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["xm92oq_cPnvkzabl2YDKS",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_violet_pop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaC0B82YYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["xoptHu1cubkrDHH-awTto",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_C_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyG13BFukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["xpLajRTq0VKGMNoznK7ge",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTdc7lY5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["xq6FM69AMUmkUVccPslKJ",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_B_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw75NQzpT2j854CWbaITZyegfXimvd7s16cO0"],
  ["xq6gVqSzqtAE3pWr6wJ9E",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_bite_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxDbM7bWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["xtmXkIdkjL1KJ95qtMX7r",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_stop_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJerXJHYyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["xwG6qmv80but_z3iS_pYY",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_bite_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtx5qNhtUYJDfpFXWm3nrcPluEtIZqyLkaSV1"],
  ["xwczcop6FbYrhCIhZWver",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_tileable_start_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc6QzqXSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["xwmzSW27eCrAGH7KyAhLL",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_burst_C_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8vY1prkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["xx7AcDPXazEcvnC1Fyu1e",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_bubble_small_red_loop.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3pJSr28pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["y2YdfEc7jLb--7q1bLdNO",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_dust_impact_A_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSUKXz83jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["y3HLUzTsc4Q0UeusSZmev",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_sparks_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhhPDgKMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["y9hPaT9TWIeRR2znKRFmj",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_A_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSHpOm3jWrEB7TyZlmpoAxMK5Qi16kNPVJuHn"],
  ["yCPTIR4Kk-sopCgSYZVeR",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_splatter_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJamRdhVYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["yC_0qppzHKApboCcMbfRx",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQdKsm2jhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["yDceDL2TTXdRK5MfE3GEz",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_stop_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPam3EVqIOpAoLKbZ4nW9Rsil2V67yuFwQhq"],
  ["yDgSlG29PiqnBr5QV6QxB",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_splash_C_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw18pULT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["yJi1tOMTB4VLkBNhxuvFt",22,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_lightning_aura_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQuyI05jhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["yLiiPOlGQLkocyIPviOdo",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_loop_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8BnrNLtkkp45TvAnoIBa0rtCf1lbyXYjVKQ2"],
  ["yMKIGrIw9jlCKiiQHTN2K",32,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_earth_spikes_large_brown.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8Wzgc9kkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["yPiWdH7FCAZD8MLtA8WTu",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoDC5hOZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["ybdg9yCBhNznJMDRU7FMS",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_A_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuhyfa4emvaQu94EYJs8HpxVzofny6iPtbgC"],
  ["ybrYjEXSWwrggItxykRle",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_A_large_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoK2qhVZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["ygtej3Tbxd4lUvUfZp8Ty",2,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_lightning_spell_end_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy22VGDSukVH2MI5Lo4ehEfAXvZdcmtWqPg7r"],
  ["yh209VmcfMuUeCLfyxvoX",11,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_C_large_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXTxzuoqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["yhLcL02SBv7NaxzNAxaGt",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_small_white.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHLiXOYQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["ylfSFqV1PyhAbiX-aMx8f",52,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_magic_swirl_large_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMN0BFNrWYxAsuC7ofQn9pM45OD0ERqkdBXJ"],
  ["ynBfOF4XiiMXHmLqHMvUx",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_electric_burst_large_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGnDwnmRfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["yo37brxg7Z0AfBnPwjbHh",5,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_quick_impact_A_small_orange.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHWVkAIQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["yrpBcpqH0y_BYoFud9RAP",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_explosion_B_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJj8lVzb4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["yuyUbdZEgrNkjm7uYIDfg",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_B_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpo0OeTlbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75"],
  ["yzxw--_Zzuq-Spv4OFyLd",20,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJur0ptICyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["z1zMY3j6aBe21YUHbWqT2",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_poison_small_brown.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMi7d2PtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["z3wbfxdSezeNO8JPgcYRq",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_impact_hit_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyGecFHukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["z6F0aNUJXZcs0_M2iW-aR",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_slash_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVcak1rF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["z7P6C8WRUpp7Ll0RBTSXu",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_warp_small_pink.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRy29Cl0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["zD4DZcNtvJkL9gHxaJcbV",29,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_spellcast_D_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6oRiKXDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["zDsP5FaRIt_HuR1XixmM_",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOSbnG4VHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["zHALx9Lmu2SQlcuwB5Ln0",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_boost_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMAEwPctsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["zKRHQCGU4rGCeWJOa05_h",8,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx1_toon_impact_C_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeRdKYZyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["zPYOr_qMLhg9lWOjUlksS",15,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_epic_explosion_C_small_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJq3D7ludkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["zPdmEOb1fFc04MEJps5ke",16,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx2_fire_burst_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJztiTJjemvaQu94EYJs8HpxVzofny6iPtbgCZ"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["zRK4rRgCRjoWlyQj0gsNw",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_stylized_explosion_B_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtERQFiUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["zRYF45OQhgXJ0oFbCNtvT",6,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impact3.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2b9L4KnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["zTMnh5HtJb14sLNh6-PMD",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/bldfx1_blood_stream_B_small_yellow.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbLlJwWAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["zURBvTO5YTTBrmJXOmiyV",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCUPkWE26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["z_751_fdqfQX-TaODZljN",17,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fx3_magic_spawn_small_green.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjRTy1o4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["zc2wLxiiqGinke_kFac5K",9,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_wormhole_start_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqQPBHkdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["zcynNG3S9bzvhkA1f7G9K",12,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_scan_start_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7VCngrXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["zgk_GctBuKegCIhnIf6aG",23,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_fire_spell_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDCeUsFzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["zhNOBQUS3c3maOmK4AWe_",10,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/expfx1_symmetrical_explosion_B_large_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCgSRkG26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["zpVwzfZvD-xDWW-ZfEGBN",31,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx2_wind_spell_large_blue.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIBo35bxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["zqQm4raU6gM0XQlyXJDCj",14,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/fanfx1_magic_burst_A_small_violet.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWwb1x6vszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["zvDnYTF09MQuUOLI9N12x",7,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/impfx2_fantasy_impact_B_large_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw8cgCDT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["zvtWDV4go4x-rYTOECEew",26,"https://theninja-user-uploads.s3.us-west-2.amazonaws.com/scifx1_electricity_small_red.webp","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQxq848jhzBPya1rwfCIqOTU0cV5xgsMeo3u2"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(191) PATH '$[0]',
    sourceFrames INT PATH '$[1]',
    sourceImage VARCHAR(191) PATH '$[2]',
    targetImage VARCHAR(191) PATH '$[3]'
  )
) AS media ON CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
SET asset.`image` = media.targetImage,
    asset.`url` = CASE
      WHEN CAST(asset.`url` AS BINARY) = CAST(media.sourceImage AS BINARY)
      THEN media.targetImage ELSE asset.`url` END,
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(media.assetId AS BINARY)
  AND asset.`type` = 'ANIMATION'
  AND asset.`frames` = media.sourceFrames
  AND CAST(asset.`image` AS BINARY) = CAST(media.sourceImage AS BINARY);

-- Native character definitions and standalone thumbnails share the scene publication.
-- Exact definition revisions preserve concurrent staff changes and make repeat application inert.
UPDATE `GameAsset` AS asset
INNER JOIN JSON_TABLE(
  '[
  ["AOIDPvY_Ko3lPbdUxofKL","b522adf290d86c02164bba0cc4bf9e08e420da26b549a41dfd951e0a46ed2d70","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJP7vLhfpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","5c81252841d15eb3c5b2880177bdc1441775d4818487b98424335fb50228ee3c",1541,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxOvrYcWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["H910LySdhM5FzVjAiMOo-","ffdd4e8bce55f77bf59df92b81505d0b319d64c70e066a77d111b7797eefb22b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPdFI2apKeUGyX2kj6u45AOQiSa1zYH0mqZoc","0eaa8f5024ac73af6a668721aaf439f808ca62c5f6c9e430c19e7cae1e32783c",1483,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqp0UxlAdkOZgJQ8mGRcdx3SsWvPelyYFTt5V"],
  ["VdFaEliF0d6rz-1orjL6S","eee8c616542fbddff9e2027dd7e2d50e8d3e88312b5be9cd4eb2bfa26b67ea5e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtkoqN2UYJDfpFXWm3nrcPluEtIZqyLkaSV1j","163cfeea732c524d0703be1715706712f06c9bd45c72ba3bfe953c714223d0fa",1546,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2Tab4AnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["accessory-22b8bbae47","af5135cfa9421f024fa2861ffba67ea9a3db112d6a4fe6d3185f7644c3e5dc4b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmx4EvT26OYrIJuNP1pvSyz29edFtKbngjRc","0ad6e755c0be9e78b7f53772d5e4f98339b427240dd0551cffc30bfba690269d",1500,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXNAWCYqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["accessory-908cb72e1a","6fd8211d1135afff46b366540c86ea0524404f75917fafb7f6e654c581334a2f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcOlTQ1SnxBpQqGNDcTHbLmYz8uXAl3oa54ti","cb972b7bca2d823b92ae86a382f8b42458992a2e193c3d664a0f45b335b6badb",1421,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyoU6QGukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["armarmour","f8d4d674efd232e1c08ca9683e997948c5591e3242b78f29b81896672a9afc8f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ29BelCnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","aead4998acf990b3239862af544b78907e6e31dde91063b947d8986542bb0c69",1380,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ21ZZJWnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["axe","8d33dd792355a0917a4ed4c034be8124a8e1c5a4f7cdfff8d2e1f67a48ee414e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzQRdLKemvaQu94EYJs8HpxVzofny6iPtbgCZ","d2138f24bcedd20cee4e7b43b8d8c0aa7a01183c4f79a254506fdd2ac3b6a924",2124,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMEWhIWrWYxAsuC7ofQn9pM45OD0ERqkdBXJ"],
  ["backwear-0446f7cd11","e9dd3154a3c7f40430dec3b1bdd0a4b7eff226057c047b9a6f9336e91ba7253a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSE4i0B3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","09675a0c8c1dadf83d03e26f929073ca72f91de318f471dae3c1cb7636b9f3b2",1495,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxwsVy6WZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["backwear-0592743168","fdf079c662ffab91d275c71d50321f83a8975e51bbe87a57ed38dffda762a4da","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HxHhMYnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b","9e5354f27749f08612a954d3b4731bb5aadf14fc739cc938b5d0dfc3354412a8",1544,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJS12Lbm3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["backwear-0d49850546","3459eee0a87076eb04f1da0c7b2121e70bd7f07ac30fa8e0f414b8c4996bef84","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeJkTKPyV3OvUJQExAi0bGoIZDF74LqSnHRdp","7d0b5355a9754b553e451cacf32d17d0a0e43152d93f616c6d421e56da8edbfc",1489,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8BznDrqkkp45TvAnoIBa0rtCf1lbyXYjVKQ2"],
  ["backwear-0ebe086227","84c4450ece8327770699eda2507c1240d784555e7317c732c83766a09239ed52","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGZfZhkRfoVrha0LP4mAS5KM7wtiZbUNXJxdC","a38d93be8da21c9887446be2e86a3c950d86c9c41a0d90b1e28adf0ec795f637",1520,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnvnVyPmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["backwear-0fb747e234","c6f063580e8ade51a2e5c17f92aa504282a11115bc15148a5851d70642fa7151","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcB90mmSnxBpQqGNDcTHbLmYz8uXAl3oa54ti","f1d794e3bed2026b774a955740dd76185c577d474833f52fc72f57e59b520e71",1550,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPEqtjgpKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["backwear-0fb9e94191","5a9d964bf09a61d7ae5c88de659748633e77a7acd3e775dc127b91140dae2c85","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5Oh9cL797jl4ubX8xrRqTZasyMp2WA5eLGUP","c656b1474a6b23fc37c348ff8283ec200bd32aabfd3043187c0ab8498b296988",1497,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0XuD2AgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["backwear-0ffb0d1837","8f864e5e4db2ea9927a1b66899457d9cbaafbe0cfef5fef4ba0813a877024a37","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUYEuRMILCIhwPniJ69VxpvAbTDWkOyGzS8rM","559acbea46e7c6cd40d34a9e91368b549452e3535744170576f81b4b40cf379f",1522,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwOZPy4T2j854CWbaITZyegfXimvd7s16cO0h"],
  ["backwear-11d3d32985","71a673f388a14d8fe81a4cd270b129eba84205d802c4d83bf873b9f3ab7dfe1a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1reFIU6bo95WClq4K0wxZUmJcvThgdVenO3P","029bd31416a2602fd80c7c9ae3df7a4ac0f182456984316d75b67005ec978f5e",1493,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSrJeGa3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["backwear-14e8aadffd","ca1a45f7eb7d0aebd7442e78a74cc8b2fbd0c476e09bf8e947f0daeb92afc781","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2Hh0oecnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b","56b6758223d642710ecbd1047491dac7ed86bcf71a75c4e4fad8f92144705358",1542,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2hdvbNnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["backwear-1af820b418","f0545af428fe1539212a4502f959e17e543fb02049cf842987fd1e341af7b5b9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRTRdQ30udmODoNtpa0FMcwI4k2Eq7nJhyvjl","8cbce36ad095d9bb628d5c2190607b0116a5af98559259431670b959940ee60c",1446,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg3KtdQvcU9cpECTimBdjaqbNn7vQsxGR1wLk"],
  ["backwear-31efe10140","8ef35625832c3ef1743887602ea07cfcae202bc0d117554dc3c85687f8d33510","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHDIImPQvYURJhgs76VZtf9wxpMa13Cq0iOnr","4a697698c5d68fe312c7d33ac42ccbce601d628023f467a95384c12b92632f25",1521,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUWvWnCcILCIhwPniJ69VxpvAbTDWkOyGzS8r"],
  ["backwear-3c5d72d415","d81b6f91ee16313f32cb71156849bdbd7cb3d37833940bb993579887db8b8c9f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUUPc1rMfUBdnwAX5LTajlNc4mrgzi0RJtqp","988bb7eb070d6e1ca0f3e349d5449a34b70c9f62c7d9028654560833d6229245",1544,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbHz1DvAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["backwear-3cd7e6bab6","6300c4e3e73a9a120cd8b55e1a9f27c7d0cb23628f1e74604d21778ef3dffc37","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlJt3dSrWYxAsuC7ofQn9pM45OD0ERqkdBXJU","4999bfe7c266217270edb6e4f0eea61d0687aa84e79ad547a0fe51627999c5b9",1499,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5CkCCG797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["backwear-444143803d","7a11679cbf55eb09782dcf35ffa95edf6ea1673b17089584c1bde2dba6317848","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu01RvRCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","19ee45249065bcf876ff0ff0b7e5781ff79251d20a188487184f340508f0daf5",1515,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6YkdZlDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["backwear-48d45e62ff","f8e37be125673f4beaf1e48ad285859d6926d630c7fec02e1b958f39959a030c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGTnV9fRfoVrha0LP4mAS5KM7wtiZbUNXJxdC","b681ae9425bf08d73535618b3167831325d85dba513b08799f16e4e5a62459b4",1523,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGUPrVsRfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["backwear-4c9653ff37","4a9d241483fb418db034de39b722533b424767cae901c1404832376331c25a87","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ53LLoV797jl4ubX8xrRqTZasyMp2WA5eLGUP","f9a3485e7eb4a57ab874803b522de2844aa2c8ea1661eafeaf44ee5546896e24",1552,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1hGsc36bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["backwear-4e8b9c40b5","3f699f5e76c3b2c1c71e9fae8dd134e292c5d0a70ba8711071ddc0adf9a1670a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAaFZlpEoZUC4muiGcQNzjfEndY5y1w20B8hT","9078a07f6f40f258c0090b6bfa19825747184cf10ffc93e23b362877b3eda667",1544,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYF16HrJOMAlNnPZ41ev6fCGcFK3hmjX9I8W7"],
  ["backwear-4ea23798fd","9cc6f31b28e4236b6739158dd3f1fb17deb8a2582e87d94fd656b2c8ca719775","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4qJBI4lYIif5CL8BKvMsOh2ZnmS7yHt0jTD3","c37ede5008ed54356e3d531e7815aba5929aca75bce12feca0b8d47f39863204",1468,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJubLUliCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["backwear-4efe561a9a","546ee43d7412c58549efec6d4ce2da33a76b8f6a045f0068598e88a7ece1bd12","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7r1ib2XKPBOUWGyFuM4DlL1v5HNTZhkte0z6","75889c1ba3a3fb03bd9f64532ae4aa783d9b9e21829586bae7090732ac59b930",1526,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJd7GyCWP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["backwear-56c387511d","95740f7fa24d50e2e780fc85c90276d990758fb965b6a0663cdd371018330979","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGeWCnKRfoVrha0LP4mAS5KM7wtiZbUNXJxdC","05bf7ab33fcfa83ac87829357d466f5c0f47bf782836ce9f2b13fec51f0bccfc",1541,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuVb1MKCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["backwear-5a4f2c4ed9","c02001b527c689c021ca4af584fdda56dcf7aaeeb0376b9715f77eb78491e0cf","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnNGwJGmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","c816275c113f77ee2b003fc61230a40b98ac8043e47cf29b0037e9d1fd331013",1509,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy5VwpSukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["backwear-5c6fc897c6","4bcb0407ca89f8fa50350096dd44e56aca0fe3c40efc9c458d1af37c7e38ae1d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJP6vu9KpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","3bfbf904486e09a4442e80ccd5ede1a4641c973ec9fd69d42e853d29fb692b6f",1141,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeLkIkhyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["backwear-5e6d578904","e15d6059dfe8e2648a8563cd62620479b240a2c8cea506b0e2f4d3b72ae91b7c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxEwrVm3WZsq9k0Von5rUfP6OgQ2TyptCKHS4","46b51f2f35591225bd8362ad23f458dc0dc34d4f6dfde6bee2cecd6fd14b7063",1467,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyo5oLCukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["backwear-5ec929ed46","1f4b32c7a1a7e36efa87ce87daaed9e4dd9b67d6071c6bcad1d947896261c9e4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrVfEA1huJPmdY8zI2ptZXAoEj1c6BMKvrQOx","6e860aa4563bd114d8ac087ec559f632a07b9fef0b501d57964ec4de07948c6d",1499,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2FUpkYnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["backwear-6781589b8e","bb458205a36227f83a776bfeedd4645873c2459ebc7c5a0e1ba64135809a0dec","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4WNFS4lYIif5CL8BKvMsOh2ZnmS7yHt0jTD3","a9a7060cec8bc2a8b14c2f9514741a9688fa81a0d339903a0d4a733b599e1956",1471,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4hrE13elYIif5CL8BKvMsOh2ZnmS7yHt0jTD"],
  ["backwear-6a3a3d6855","f41ecc2af1cd4822275d3d96d15491f17d4df2e8dcf88538266d53ea1a8c47d6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0gsn2yG2iOewJtjGzvNcmEX3TBnoSfMDZPH","2a155273452cce7eb3ccac81dfb97ba4652584315f8c0ef06d0a0034f0385419",1534,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXKCkFGqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["backwear-6d53105776","461e72800e1a852c1ef46dcd6d6e859f8fa7442c4055fb0c348532e4f5545e72","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYFcUE9xOMAlNnPZ41ev6fCGcFK3hmjX9I8W7","b1ddbe5492bbf1062b309bd6b187561d1fb24a92dec877715176d075fddbff54",1486,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn8avfCmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["backwear-716dc2771f","555b3fa6578afa76a2b78a0296a5706f4c61e19c84706798536b23cef1fcf280","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ39nkSMm8pYHJX5rdkUTfOKtvu2eGIELmSWqB","9c9f5306d80f67bea99f38ac40c2e60e2ed0c3228ed295c5d2b9347ed9d80c77",1537,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ1Yy1DjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["backwear-7ad374317e","dd5634c1e0b1590f5693b023b52169ad25a95a3030f39d06a60bb9effd9706f8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWlVnjCvszvj71yaSYC0MDOmbko5q9JAGuLHf","895aa076510794b47d1c92c26f263598bc01d4b8f4f8bbe6b9ed6a13738529d5",1512,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPhzP42pKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["backwear-7fd7070a2e","0e6a0af4d8fdaff1cec05bac342da97ad41f20e28c186ecfc1d1a0c14193c69c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJm0F4ZBHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","80a2f2b6bc84761a6d29736e874c8a984aeec31a3913a9bd4fe888b1ce08eb5d",1489,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzfQ5q8emvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["backwear-80336ba418","5b78905bda07768e682439100cba44c273dc56f9ccf1a5f39c73bc60caa678df","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmMJNG1HE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","ddec9281ffd717a6de98756a3b46a8218399700438c3b38033acc90e8d4efa42",1543,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgHGQNEcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["backwear-80cc379c16","6abf4c8a92571a9b382f4e5ac723b3d300fbdf30129fba675a105f2bc0679daf","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6iZ1b0DfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","ab0aa8988f86f400d832ceffcbe70cafe9526ae9ad4a605d3188520f6fe228c3",1509,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaf2e7pYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["backwear-82270ef9b3","cd859b40f3b9cfc327eef0f3149df696b8dd052648437881a884415f701cd500","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8dSsqbkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","d8b750b812633815bebd985c2dbf32ed2a3f8e137eb476b6f77004efc7049919",1546,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZwAbQ8aYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["backwear-84067e907f","540273f70fffcdf32989f9232c5cb50485004161fa496088e69f7f3fa6f9f5c1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn9WbHQmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","57b9dc4f1d25fe88d79c739cd2cebc7ed97b07afb3f7fab37e35b0229915c410",1537,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlW6fpkjhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
  ["backwear-8e9d5d7a9b","363e192fdd6bfacc06ce224d1d37f76b9b415fe1307da386c3f9641976099417","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgX5DkIcU9cpECTimBdjaqbNn7vQsxGR1wLk4","3e0ca6d529c33ba1a971bb3593016b3fd98657ab27fd33a05d41903855e1fa08",1518,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJv5zewoEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["backwear-9000387326","a8f0e77c93271b5f76b56d45f92c17f207e8ac20ebcbc48916894115fa3a6bf9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTRwVUz5IU29dZYJPoOKSh5vmlqatMub3EigH","83e0511fe500d8e0ac0faa3d3264d361c95c2d6758fa8a08f64733f4ee49139d",1517,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQC8rEUjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["backwear-902b56e6ad","dc6e4b36f55fcdbdae54b0d5ae17a2d4b2ba5ca24a0383281bdc90f27c8c5cd1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJafGlK7YYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk","19368e60cad3a593786df80787e8d86cbb195abc91bf9a3f16adeb298720a06b",1540,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhethe0MfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["backwear-a253be3427","b20d45800ace876a4a18d2e77442cfb26bd1dda3a257bb7e8732cd92bd3d966e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIIF4FtxfOewksxBoS1HQCihpL7c42Ky9uUFv","14f6f19fa6b1ad4473e32c38392719bc7b8229df638e444736bd1301bb2dc9a3",1511,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdg0GwFP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["backwear-a4a91b5ab4","d9c981d269c2608e032bc66102010bb644bfe38726894ced9745d5da8ceb390d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJamZB0cYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk","e8b2a13c5dce3979e30a8cc4e4b36bcd93f39abb4b847f5b42d548527e519638",1546,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQL2JD7mojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["backwear-a540dc8480","7121ebf603e00e893604843f2f6c14f897ece30c23bd321ed02d46fafc6ad2f6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQX82gmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","b07fee3626ac2faf84cab368dffacfa398072fed2fa75215e00a915632faa10b",1538,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8BzOHEjkkp45TvAnoIBa0rtCf1lbyXYjVKQ2"],
  ["backwear-a571dfba4f","ab4b6d3cc5662e49f1d6fbab8639fbe0931abb1be87a4daea9c1a512a7665f96","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUmYb8YILCIhwPniJ69VxpvAbTDWkOyGzS8rM","747150f48c8563fe21aede757d042d6859774d03d27304cb8f84c3f670e12436",1536,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjhP7Yq4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["backwear-a80ce02ff7","417ab6ddfa8b521d44225e209edf96294937d5150200437e489ec8d2c745a261","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwFyjWhT2j854CWbaITZyegfXimvd7s16cO0h","b923241badacbed5598c34adf73e994c90d53ed26b0f94760f5f8ed3ae8a3f36",1505,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOnQyDFVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["backwear-a82035900a","accbdfd16e7f482430f532043a21fb3044abf26aa1a0ef1ca7f7dcb7dffb69d4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2Hl0VsQnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b","2aa00dab9e41dea65c59fd2288b783f133c630ec3c3f2949d6ff1644ba6a947a",1521,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVMnGGQF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["backwear-a9365b863d","896a768fd6fbf66362e3ebab20299dc68f2f9b070712931bf45f9b8159653664","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2rNoizukVH2MI5Lo4ehEfAXvZdcmtWqPg7r","366cfc2c37d6f6ca933c77ac1f42263fd9b0849b477002d4daa9dbf0f9cee6f2",1513,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqy9h4CdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["backwear-aa0f64939c","7a4a0f0c319f88d8360812d950288c948a15f81f693382340f41c1ddd7e3c83e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJC4el5G26OYrIJuNP1pvSyz29edFtKbngjRcA","36119531853da9e22047678343b61a4b0fe696d076551a72c3e005bb47773df8",1510,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTX40ZU5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["backwear-afffa352f6","d7b68fe96d4792c6117aaeadca847b98f55b73268e4e02ac409f15aa1e2a7a40","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFLCLwrG2iOewJtjGzvNcmEX3TBnoSfMDZPH4","d8266b362d85a5e126acec8c2d0bced57075fd9ca0ebd5918850dedd2d24e504",1536,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCkIM8d26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["backwear-b5a1730597","7e01c23bfdeebfd68bb876b78eb481b1335d044d60f31845d09f7f1a8cc09ac2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJupFH7PCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","a2ddf7089aab525ec49cd37583c0e25a64c52ddec1302e8feae6caeaf02c60a2",1534,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFAknVxG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["backwear-b9c4fa6911","579b0ebbac7e718cc88a52399233cf8690b86b1eec521991d17265b0a0abdcd7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7ZVim9XKPBOUWGyFuM4DlL1v5HNTZhkte0z6","8269f35a7695d500359b4ef78a360252f66e6269655ea4578cf93cd7e94ea91b",1477,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyihTQKukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["backwear-bcd1cefeae","2653c660a863afe2cca4ce555921cda677488468b89feb931abe5152c06aadb8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhgIknNMfUBdnwAX5LTajlNc4mrgzi0RJtqpM","7e974becf76f4abad33eb570197c9c0356d4c3bdd630f6933e57d8b6c3e5faff",1506,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1WalVg6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["backwear-cb626a0b8a","9346c098320fcfc037ee45817de77a44775fcca2c0f5405dfcb4ffd1649c7582","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPMa0tbpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","002bd7d911f9d0ba6c7f8e06bebf031d8af0671c7f30b588b3db1dfcb586aec9",1481,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz9DTKyemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["backwear-ced783bfa1","5251098afcad0bdb8fc92d20b374a54c4c54cb07fcf6cf7f9b1f951e94284a1a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWeOLnkvszvj71yaSYC0MDOmbko5q9JAGuLHf","f935a3e5cc3d7154ebcfb27aa9c1f4bd19fd047f296cef521f5be3fb1c117771",1641,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg3BZUyKcU9cpECTimBdjaqbNn7vQsxGR1wLk"],
  ["backwear-d4540f5e5d","246f6c252ea9e051d4891e7c8cf9cd6821011641841e9821c9ec91299a72590c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg3eaBQWcU9cpECTimBdjaqbNn7vQsxGR1wLk","a63c3b7643c6ceb085f11d26c416b0aab03afad745b902a3ce9fe27668971764",1542,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAydcAEoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["backwear-da32ddf40b","296acefd975bf64e0c082f166324e37b583237fd5d8b131ecf2a53deb45a2957","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVjW0qrF2veAXohUuE59nTQHRJIYjtiG18aF4","316b695131bc9c06789a36071d3a2c1bb7a0881f43f8237b6814dc950df57709",1519,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJI0ac4TxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["backwear-db53f7390e","df735897eaf899d954ab9252762f89ac17a885518d15ac182ee907d638ba3294","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwURIYaT2j854CWbaITZyegfXimvd7s16cO0h","00d387e85ee0176eb572aaeea9478d76f4856204c20733e532c171e5bdb5a477",1518,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8B6M0vukkp45TvAnoIBa0rtCf1lbyXYjVKQ2"],
  ["backwear-e0b1875576","5a53a8873991d1155f3446c2fa2b6f8602ba25c5378793c7600d8bab9e1fe272","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSeww1a3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","46dc63bd4743be796945fe0be486cd1063630c9d1b720705a643c0c79c2bb0a5",1512,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMiGhxftsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["backwear-e604fafca5","7d6c85ed33f1c2aa3696ee9a6dcde86ca97e3a0a0f9c045d1b84d49051b8e556","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJD9ygVYzEwoh0WXMnscL279N8ayVQUCbRzS3p","a3fdb76055575d1c12123aff72d90b42558295ee178093d79ce3618b972d936e",1515,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyZR5oFukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["backwear-e68af7b572","a1a3dbbc0510ef026ef9f7b97c293e88ccb6bfcee542393943707c0005e4c9cd","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HIvhfCnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b","9b9c633cc53cca11892664de92b5a844f868cf0d975ac5220b42a95db3986a93",1520,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0UICZAgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["backwear-ea2b2f5549","230ad914fdbf340fd4b1704a54d27ab2dbe68c6785475f51ff7abbd0df06c7f7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaa3O21YYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk","0cac02ec1494865296dca5a09286627dd6291460bd74dbb349f746c71e86c5be",1537,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeOkWq7yV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["backwear-ef720c1081","dd0841a7aae4d73fca01ec5900eb689e1852d35b75af90075c465bde71cf2300","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnjGBfPmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","1c36246ac663f1ceb3ee2496bda63d4527de7377a92baa4d998d2a9b17114a21",1470,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPvrDwCpKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["backwear-f03d8f1162","4d561f99ded204cf195d68c28a8292668d51688f83a8079f163cae313eddf4dc","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4wM4RWlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3","fc4b92579e51eda181ecbd348e7c80997baf13367969377cdfdd87fd35182a7f",1537,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJATdPD5oZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["backwear-f8e5aba836","b4b3ab1caa8868d199b461ec7ad097ae88d810b1d7d021e0d18034d47f6ad655","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ66YxFCDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","3966a860c131a41ddfa96e38b4b68f1c475901facc5eb879f43647a2417c5245",1522,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTXOsHay5IU29dZYJPoOKSh5vmlqatMub3Eig"],
  ["backwear-fa00e0c420","61ee730df00f513835b9d4b81a773d0b7feb66f1dcce9a77f90ac8729021fa41","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPwAksJpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","a0d08eabf393ca6c57bb96cbafc42c397b7b0cb1a5281022034f3330af1d9c83",1539,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJonWOPzZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["backwear-fc3e8b8ce6","48266a9716687a56b0822c4324321fc0b304bd4582c3734ecb0b02a3035d5bf6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2hR8b0ukVH2MI5Lo4ehEfAXvZdcmtWqPg7r","768c4de350e71fbe3d4155b2256c6582283698377126ecd2591634351ff1274f",1550,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpT5GeCbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["bandana","c7c22078d4c80a6115ec745ed67d12d0b42746bae3ec160bc2014d37e88aaa0f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJo3zfl3Z9MPZpHJ7VliuEWDfATdxhv62SXnm4","dae7175aa3e8136f16ed71c25b18aec7fb109f1204d5d57c7e9e238df5040c67",1498,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZOcTj6aYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["bandana-bordered","946b337d4dda6307177835975bdbfe644bc339796cb2184e430075a8769536e9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVlRTVmF2veAXohUuE59nTQHRJIYjtiG18aF4","e5264ad6c06a67d8364d0fc186df9b844952c9fc20a49f7d630bc8e207e8c0e2",1478,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeAbifuyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["beads","fd45a0a0a7c6992dca0008b7ab1202ae4ee1e02234fcfaf9095018f90ff5a27b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbGOFTHAtYUndMi56GkX19q0A4PzyeIloBrEa","c45de31440e23b3e6e322e5a8ca3ac48a6d1bec7e819e6d4af4468cbd3ff439f",1146,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdQe0rvP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["beard-full","6ebe776faedb9faf2c2ea0c9afc8107834b1d37aed00b127abd466f0c1b98f8d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5lrgej797jl4ubX8xrRqTZasyMp2WA5eLGUP","dc11981ea4d7d19d7c0193ce5a57f89793da6d1a8907157375c5d76c499e76ae",1270,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJT02qP25IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["beard-long","b8180fc641c66253b63ed4bb825dcbc8f09fae146b3d63b9ace34dde90044abc","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtMaRz2UYJDfpFXWm3nrcPluEtIZqyLkaSV1j","1767fba14938f75892ede2e31691d1bd7e774be77723a1742a0ca699f3204023",1302,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6vPpBwDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["beard-stubble","a626215fb3fe7a356dd3a5cc249bf2cdc9349f72e12b77b124f70291e1db5d01","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRCtxlC0udmODoNtpa0FMcwI4k2Eq7nJhyvjl","4ed4c6e3c4ae620eb88cdeaf840663d12bfca4cb62757617f91c395426a1a43b",1271,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWSo5zRvszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["belt","3a1f3a8eafd712616fbcf3171b6473fa521d7899dc5fe63898c281d5edc541e9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJun4vv4RCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8","8e07ea241bd03d9d16393ee526a8f958d6ca5c300c1a9dcd25109be1e9e0f10e",1061,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMhRGH9tsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["belt-double","31040cd4b6860d79abf4af8d473972f1fb3ac2b693d3ee35e4e8ec41e28f3e62","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAuJqXEoZUC4muiGcQNzjfEndY5y1w20B8hTW","20a4133ce5f1ecbbcef3fcda422b8759c60e5eb74801954bf9c7dd0517ae500e",1079,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqsbwc0dkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["body","800d1197a574dbff3a34f3d7863ca29bf6627d3f4786dfe56ea6edd100887091","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrWZeQThuJPmdY8zI2ptZXAoEj1c6BMKvrQOx","7dd1b08a26917f164b5d3b4434e007b833b43fe2c4f19969ecc0f039e0415718",1474,"body","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPSdjAqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["boomerang","fc973baa516bfac6d5bf42ae2e1275a46aadaa7c5963791d2ad2347dfb72612f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZO9miD1aYQrBIUTu69nkMxWmS4ah0O7LVCp8","228f822a0ee87e7a07790b5c3d83dd3b4f3a4aa03c15faa69ff002e394fce8c6",1196,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJM0UMkmtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["boots","7f8475786b5c59382c70374e62baea60bb3862b7e0aaf610faba62563cbcefef","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPdoftFqIOpAoLKbZ4nW9Rsil2V67yuFwQhq","196ee27261b3286098a9d503404d5be82731a94d007900ecece411d3fd22b6d7",1500,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnI5rKNmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["bow","7cf0fdaa2ff2cdab348a7c5b1c492cde2151727c59001f4cfb628a075547b77c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpXeouabKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","1c911865aef51ad86c7fc9332b4400f7522779c153acf92634d804592c2d744e",2207,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTXFfNvx5IU29dZYJPoOKSh5vmlqatMub3Eig"],
  ["bow-compound-01","e6e1c01d18662a80fc9ae862661a716e9601e6307599b67269136199dbdaf4f5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxEdegNcWZsq9k0Von5rUfP6OgQ2TyptCKHS4","703f7649f9f377977b4cfde3fc96495c24991f80468b9c4eb9f4ae4cac5661e1",2208,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlKU6sCrWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["bow-compound-02","bad9f03daa2af276fb63ebea108a693a2942b195a1c36b31fa165c2098f729c8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwsbSZ0T2j854CWbaITZyegfXimvd7s16cO0h","55be007603ea6c2c55814ad272102be90471733e5063eee610cf9fc1a64a448a",2226,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlJZ5cbjhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
  ["bow-compound-03","a1cb5289c24ef3d45ec293eccbcf1ead461ab74e4b50f3fcfac59381621faa2b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6wHxTFDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","81d1d0eb7be5a0e05b5d81941d4b7a795f3c27dba5616adb8075f8452be2259c",2198,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH75eAFQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["bow-long-01","2f2e09ab1d33cdb4748216c7dd3aa5315deaea3ccbc7aaea021f896647357ffe","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMb8xGtsO4cexqW2RDgkE3zZbNXSFGitmnar9","8e75434ddcd86569f5abcbcffb05a74397862e76296665ab4f4e7cc300e19e25",2183,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7QEGAMXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["bow-long-02","95c6f32d79ceeb1de7dfb5bbaed55533a0797fa907a381193f59caab6e1f8315","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQMThRWmojJ0EqeDCvBrNmZaXVdY97gSpOWi","189c5d96c64049dc6dece6167a0e76d0b29553f7b7eff4e7ecc2d59088b7c000",2357,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJo507snZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["bow-long-03","2380426b8f3477a630331fe528c3af60469c33902f34b1e3786c058425eae8a9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnqUOt0mojJ0EqeDCvBrNmZaXVdY97gSpOWiA","6b528470e71d977e74ce9f174659c690b7ed22935b65f75bb94172a17c2a7d93",2145,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQmvYErjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["bow-recurve-01","e0964a88f51e5e7489ffbb741e4542880651c42265368c95a307c86714646b8f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjzsiHH4XzPI8f1v96qBot0Q3wsUp2nxu7SMb","a02e1828df67d8f3640013d26577a013a49c82156f0b6ad8418fac2c0d18d69a",2187,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOGGYLIbVHevxIThUauQkGJEBY3D2cPqy8f5s"],
  ["bow-recurve-02","dcb7a472fa4eda64e6b26086544378d75d7cba5602657972c3eb7aca9053ce2b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjfK0XxHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A","e2131e6a04386dd99f7721271e057af98c7b1786482ce6ca7bc8c075a139d619",2159,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzgwjGWemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["bow-recurve-03","cfa011ec9d48c5b4be15a046084d107f738342710292a9e8060f57d346f35502","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWLx7rnvszvj71yaSYC0MDOmbko5q9JAGuLHf","ebbe87908a33f9baf5bff7485744ca0e825bdb9610ba90d7bcc758bcd3e7d0b8",2166,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmM2BiSHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["bow-recurve-04","70e42b33fb65a6c23513e3657d79ad04eb222424047fd7e160c62a8d4833111a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjuiiHn4XzPI8f1v96qBot0Q3wsUp2nxu7SMb","2aa449ffdba97ef3902993451d5f055ad6f3c61a2d1ac4233ea3be046a78b831",2335,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxEn27kWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["bow-recurve-05","b92c952b9b7b89be3541a44723978da424b94bb1f39e6028382a668630aa7af1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0tKnvKgrYldRWJcD6vE10SjNsXHeA9pVMfQi","9b882f25409f301112d076d5015a1e30d82bcb08b7991249c2cd86fe8cebc678",2271,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvo1zHHEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["bow-recurve-06","61c9a73ffdb7bb0dfe62a02765afbfc17ae2028c7fce2c04b5bf028c78fa3235","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6GRv4GDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","bbe5f8c3e792d8642d637b14d3721b1183f8aa39dcb954ec5ad077c38af412a7",2232,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQESx6LmojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["bow-recurve-07","6fcd1f61fad257b1fdcd53ea2e2a99b56f983fb57b3de6fa81fa92bff959b695","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrRMNnHhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx","9eadab6b9510b6a6c6f863db256e1ddc64877bf5a9e8e0fce67ef1e5494489e1",2238,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmq2U7tHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["bow-recurve-08","412ead50bfedda12f63f0abb6416239fe676f582e45158bf61eb047524d83ac3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJr6zaclhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx","fca4a137018be23eb1a26f754b44d99b38f66537934ced56afc01c08475b9ff9",2138,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn1uIVumojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["bracelet","9c77aefdfedeacf832c49fe1cf90dd07637a2f73b55ce22b9819a259644a5e80","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRk5AAp0udmODoNtpa0FMcwI4k2Eq7nJhyvjl","a87a03ef8dda36468a26eca66251bb44a817c4d2f5a8888021115082e610b553",1241,"accessory","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhh5aPKMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["ce0mFLGVHWramfRoOzc-g","ed67908239821ff3d29c2d3b47114e6abbd077b42fda3fc05de891e1dcec9281","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz3YXktemvaQu94EYJs8HpxVzofny6iPtbgCZ","80b918185573cbd7ee83cf637f306b5be68742b58dc089874201fa4648070946",1478,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRXWWjb0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["chainmail","ce61f51beab3a03e96639af35f16dffd4781d8639164da22c4e1ea2fed6ebea2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQONAPOjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","02759ac78ea7bd01393171a7607e9fc0162ac1e58365cd27e4c7b5803b26513b",1603,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWOenoWvszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["cloak","8d5bdeb23efd415b84d94511d76e4291095e18c5fd8e0e920e9465edf632bbca","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1wxlwy6bo95WClq4K0wxZUmJcvThgdVenO3P","8bd1f2639010afd1b2a6fbf01ecbd92ad8d7f0a4558eebd378b28a92478be13d",1070,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEgkRgGLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["club","f966d0a15ae455b3159eec42f92db055e9cb031c1ff2f65a70e88a62d40eec43","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUZRMkbILCIhwPniJ69VxpvAbTDWkOyGzS8rM","10e913b14a380dd9b3ab5a6731710f25631df7a20a8e56487bab6bc9f46dfd30",2052,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRhOk520udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["crossbow","01d3c846aca4fe94f24b468df015c10c2d6d99a5abefb18b166b464fc6c91443","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtRSlFyUYJDfpFXWm3nrcPluEtIZqyLkaSV1j","50e7796ed7f032e48428e7d9543e7cfc5cdd1e9af18087e9cb188ecd2069909f",1985,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJR6Umjv0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["crown","14c2c185d31c8e3fc49d49d59c32d88d2ede47ae2291c9d3e2cdc23decc39e47","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtMkLvyUYJDfpFXWm3nrcPluEtIZqyLkaSV1j","ce52076d181dac9e69b8d9b8d5086212cb66469467f861eeb64e9448dd5d5823",1435,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnXGqrnmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["dagger","91aa1c9ef18ccdf6981af390c491bfcbe3c680b34928e0241f92bae6a7fa57d0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeLL1ntyV3OvUJQExAi0bGoIZDF74LqSnHRdp","c756ba64e5819c18b15d28521667702349b549e3e8af1e116be9a3f834ff6031",1987,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn3yUEwmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["elbow-guards-1c066e87c2","0c12a520a0642979cd20ef51cb51dce8967685412de1871df7ad8e58032c4656","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8MQXB5kkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","0ebe10ca58905b6db6c39d0b77e204ad774e76bfa695d5ed0429475d2d304cba",1521,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc8eiGBJSnxBpQqGNDcTHbLmYz8uXAl3oa54t"],
  ["elbow-guards-644e0c9639","da4600bb7a82a707424a43ed42ff54e1684327af9c1f48f4af6a89c063c61957","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgCb5skcU9cpECTimBdjaqbNn7vQsxGR1wLk4","bed07c7dcf2fd4c44da7048e6e1dfd0c7370273f84200f8a7ade37d6146dfd35",1369,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8L16nBkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["elbow-guards-6a78b1d68c","da6a4cfc60d6b49613565e9285bcd5e2e3bfefc5d71d0e93c96ef51cf7f1696a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOmsb4bVHevxIThUauQkGJEBY3D2cPqy8f5sp","183c3145f9a25d30721320b1b49295c2696a4c69a986dcd5d86111acc37bc0db",1143,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzMI7iwemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["elbow-guards-b23f990fd6","b7e392fec41a121ceb0cb89a30a0bd9abc9227ad45eec987ce94b024750eb4e5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpoDqmYbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","7b3d3d13ad372d23ebbe14c31327c2d69203504f6a6ce00774d571edbbb2d970",1392,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAUqJ7JoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["elbow-guards-b442794944","df95ab8aa0049cd0ac346b66024f59841b86a1b69900200d04aa629dc254cf3b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSfv7Lq3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","39a7245675719af763e3b6e5213271bafee47a328ffe767cc3ba9cbbc2fa0738",1137,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlCOvcJrWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["elbow-guards-d35aa856d4","01d8b7edff1810b00355fe7f572d08af5733d06dcb131249fce1b2784411987c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUB5zE0ILCIhwPniJ69VxpvAbTDWkOyGzS8rM","f4fc850e979724aa7f5d9fedf30c43ba1d4fef5fd117807876fb9fba942148b6",1688,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ702drnXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["elbow-guards-da3858f7a8","81ffdee2722e6ca76cde011b769bd13e3296e9262d61864b2d057fcd18713b1f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTnVzjq5IU29dZYJPoOKSh5vmlqatMub3EigH","98c91a646eb92d03dd4e9b3de2491f9d792a8f2c0db26fc1ac242b95164c19a8",1573,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjAqqT84XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["elbow-guards-f175754a0e","738d7df8c1d884b895444b0092d9f11b6495d5d0f43686b2f79f3269067a6a89","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdbFDfCDP62PI3ciLaYzgVX8FopBADxSrGmvQ","1f0fba00f4e31cacee5dee186680df5c34aa297e308496cc6eb632c6bca30e62",1348,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQpgGhYjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["eyepatch","1f73e3075845b9d5dc5415b3a48a9c2667af0a494035dd17c7fec1359f5a0924","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHZXbzOQvYURJhgs76VZtf9wxpMa13Cq0iOnr","3bbf9aa06f32443b493b48681c88419a2f40b53a7b5933de679ef884f5d4cd68",1489,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1LRKsg6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["face-059c3b0690","b55454b06fac7772e80ea31e0a6ec54c156db9232b143d79236030b6b3cd8f56","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrnSwxphuJPmdY8zI2ptZXAoEj1c6BMKvrQOx","0cec385ba0130c9fb08d598ec6bc7fb0878cac510a01753b00c073039a1e4d3e",1663,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2MDIIbnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["face-0fb6fcc9f8","07bed4580df72e4e349d57c68018e928533bdc5ef89c550ad75e0e4b19cef8c0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbBfPq8AtYUndMi56GkX19q0A4PzyeIloBrEa","c780de0555b0bff3d2d349bfd69bea581c497aae70f1ad9559c8c5bdd44192e2",1598,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZOR9oMBaYQrBIUTu69nkMxWmS4ah0O7LVCp8"],
  ["face-1192fcd626","37704712bbc1a2f8223397a51bf94a7cdcbc597a3c55b9cdaf04c343cf7f5d67","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJatLFZiYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk","dad54919b53520486438b56c5c452980b12a40871a8b444c0ca32551840c3738",1632,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpoczANgbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75"],
  ["face-134056ba02","c26cfb363b8c517f203c270987d182d6fd431c2b2f73c043f0eab73b4333de08","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmsLJcLHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","539b91bbf62720c29259645edab25529db31f6c79c074ead0aa8e909062878fb",1587,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWM7Nk4vszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["face-1b183f7150","4525fe3038b92741076fb68adc88ffd246808697001712dfd9a895ccc6438fb5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnMLHP0mojJ0EqeDCvBrNmZaXVdY97gSpOWiA","27e374107beffe201ea15903908865b80eb39bbc2218bb507aac5af3befa1442",1627,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFanCSbG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["face-1cbc4c05dd","9c1e99953eabed21e73c63235f0401156f6eb9685ec9b4f496478e5a32a0d7f7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJckTktRSnxBpQqGNDcTHbLmYz8uXAl3oa54ti","25f9cc8ab0ac5133190b60a3efd89ad7b5b59a51bc69751211b2e623fa85cff5",1623,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1ifKSR6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["face-2077407f23","96bbaf9c00b44a91be12626e86745804cb4ca1ed9a9ce35551f8721b6dbebca1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0pRl22grYldRWJcD6vE10SjNsXHeA9pVMfQi","1553ae797a1378c4166197fc1a4e49e6bf52281d52a9650ce3b69806ef7d5b01",1618,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2SV00VnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["face-209b2d4c8b","c42ed5fa6171c7ff48aee75f52a8ec3d9384d39f0121765a006691007cbe4e19","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJls9bL7rWYxAsuC7ofQn9pM45OD0ERqkdBXJU","7f932a8872a0a4eb8eacc83dc14d71653882072878f7573439c32f9f0f9aaf12",1594,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQH4KPhmojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["face-272427b59b","79e7219f26c552cc52e717b35bb5a4cd6abdd43a9d907023a6b292690bbccf35","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIfzjZExfOewksxBoS1HQCihpL7c42Ky9uUFv","dc0ca80e289330b1426161ab85e5eb81022c98f2d712b6026c3340df11791835",1596,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpSYs6lbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["face-27b4a4a720","774acbaa53bd454f83dbeafdd443779918cad233c103fcf65cea06d46ad8c43a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc89N5diSnxBpQqGNDcTHbLmYz8uXAl3oa54t","9a0df8a791952596445d5a9af58ad0414bac403122b3199f98d53abfbf99cea8",1575,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYY0fVVOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["face-2f2477610e","4443989de6f9f3a4c322d58901d0a95185b48c97a1faf7ef7438fdd495bf4840","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzMPEzTemvaQu94EYJs8HpxVzofny6iPtbgCZ","9b342b0fd778a2b9580c8e8043a33d5e5136b6415a7869cbf18b334055db1569",1621,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtqvETvUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["face-2fa5f521f2","569c208b575c046aa56c5f0023de2b0ea3bc07f627a25956c279e8314275c0fd","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZOSIINgaYQrBIUTu69nkMxWmS4ah0O7LVCp8","e1db3c7767e0a9418f2c4958bf2f48b70da808f7319c421ff3a45fb07b157c21",1616,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQcgDcSjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["face-3cd0a2331d","16774474008be6881c0641d81e42e6a60b0cdcdfa3a7c090a4590724b3c1c99b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpJ4V4ebKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","e5e38e2e844485070d1418051cdc8f55c822682b49e62ef592b89721bfdfff36",1625,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAgr5kgoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["face-3eff969c07","0a0e8adbc82660bc2083edd679d8220e644bac44927da3a4ec698ad48cf28966","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMQTFQVtsO4cexqW2RDgkE3zZbNXSFGitmnar","842a103785d2e2100934795bfbf4692bc4534427236c990e9ed1d51aa1e23afc",1624,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAgr5kgoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["face-41ca923cb8","19bac17680ae75171ce702a99015c71e30aad66f2f525e09dcc242b4ec6897c7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJW7cxjAvszvj71yaSYC0MDOmbko5q9JAGuLHf","28012412946ce8fb73eaabc1a6963dbd1c065787b1eb048e8aa3799ae39aa434",1609,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5nZqXT797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["face-44e0f41803","afb3383d7e6d3379404bb16843486d7068e628a9bc5c2a44d8289b56bf20a4c2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeOSRIIyV3OvUJQExAi0bGoIZDF74LqSnHRdp","6629c0c734f2182d67e3d387ab204f887633714d301cd36a1cd7ed4ed373dbb4",1597,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuQPaDcemvaQu94EYJs8HpxVzofny6iPtbgC"],
  ["face-4aed2efa98","37f737f2392495a4cfa942f0b56936b47a466ea698eed88055f87640f47aaab2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxCLBxJWZsq9k0Von5rUfP6OgQ2TyptCKHS4u","9782f651ca66c2759236f15bc595eb41ef9793751ac71277afd09b7e7d117b3b",1622,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlwfeXOrWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["face-592f185430","a49349a3b324a11a7edea881b836bf6d814362e4bc7130319454fb349fe7aa60","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlLiaxyjhzBPya1rwfCIqOTU0cV5xgsMeo3u","b743ee9af7bb864220fdf98ba501bb8a4db7f20ac5cce3cd7861d834907aba35",1614,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjrimYC24XzPI8f1v96qBot0Q3wsUp2nxu7SM"],
  ["face-6088a1bd9b","f3e45d769ba8e33dd03633932b029cca44d72e0737b94b1319f2d8fc30facbda","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmhefkS26OYrIJuNP1pvSyz29edFtKbngjRc","fb6f1ca43896b2ae8eb29cefe08e4cf749c3138a821ff00d87468b8afcd6bee7",1600,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJD1xLAtzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["face-63a8133505","f0255ccf556de3883ccdbbce55a2377f892bc32c6e2b5d7f7e6705e2a6beaf1f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjrxiwiH4XzPI8f1v96qBot0Q3wsUp2nxu7SM","0e59640d9a131709dd8a899f05faa2c81f42bdf6fedffa54094e5bf7c296c002",1594,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvlF1yWEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["face-68f7ceaec3","80d14a4223306ae39c25980464ccbfcae14dba84149b55332473f5fb89507746","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQuIWHLjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","487f00f2990f39c5b87ed7be8d64b66017f674cb40f75d5cd6fa5af7b4b2379c",1600,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzBEIG6emvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["face-6ffa92ec38","785f03e834cdf443172045613c208a7810d51990a9c44541493fec8cb375b58b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy3XVWGukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp","dad0b9b9208f8b717b3a4c770d73fa492e142c24126ae64a924918af513e2b4e",1603,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQa7EzgjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["face-782c4750e6","66e4e7fe572f1e6081c7a8f6d5d6ae71196a2c0554e8c9327805be7ec4801c20","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJINcOHyxfOewksxBoS1HQCihpL7c42Ky9uUFv","d6e66168b5d3bfb976888b8a85cbaf4d4b674712dd1a2a9c004da8e719f33d8a",1604,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhYkII1MfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["face-7ec41386f2","3d193a1148de0e8f61179f700842a2602f4dafd77b496f353f297337d50ff96e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYF0lPdYOMAlNnPZ41ev6fCGcFK3hmjX9I8W7","31f4fb040e6d62f5ecc5afbc42ed9ab8e8d1af0161be78d436bf0050cdca83e6",1593,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQa7EzgjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["face-7ed94920c2","c2a4f21b9896114581da2ef6c6e0d2b72194feb43052e7d9ba28ce5bddd8afb5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVVTWqUF2veAXohUuE59nTQHRJIYjtiG18aF4","2ac903a58849716d9897a9b9f811b30b8b875c068931ba12bd202672c6483da9",1591,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQa7EzgjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["face-81814d6e2f","8d4efcb338b083ec202a0e1c6cd48dd9c0cd832f70beee2d897e17750cf040ed","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaQuyHJYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk","4b0e0ceb0e91051d26aa773fa475b182dd3ef13ea33b609ec9802fbfcf97b7a4",1594,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVfeaO1F2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["face-81d97e8405","d7ba03f57c16e949bf6ef372536712aca2e2122d9505c8ce7ac8f113032cdb14","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0zcXE2G2iOewJtjGzvNcmEX3TBnoSfMDZPH","ab7bf1b48f4985ee296cdaa7303c374b0286e55f5d911b19f3efe1c8e0c128de",1625,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSbbVQj3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["face-84ee4ab1c0","34edcc56aa042de6f6c4c2913806005fa6cca60be46334c51c1ad3ae580909a5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuFYFaoCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","1f35ac0fca8eb0aeb6bab4e9af53fc2f1879a4e8e2a4cff3969cc86152163c27",1625,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVovb6vF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["face-86c095ceec","bfbca2bfddd9769f1b8809b4b615fc80ede9b159daf93cfb5c4af2baac5ac660","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYFKGCFgOMAlNnPZ41ev6fCGcFK3hmjX9I8W7","54cf8cc4b2f169477f2d3d8b892cf2cf810091acb164ed0e3ef2f782bd3868aa",1596,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDagRGGzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["face-913e5c011e","e48e2cad9bd5610b247cd288bb410595a747527f4ca23fc29724d5bc5a7e0f6a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvD96PhEmSnXwslYEpV1yOeNL8gMtqhjPdf36","e54788f2d360477d5f9fcbdcc0d4048cae12087eb2ded74605bc27ef7a5f6124",1606,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMDzhe0tsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["face-925076ce8f","07bb13fdf2115fa26e4a7435103501b4fc17b3e5f971cbe0ffba78354a9d078c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjwPNjS4XzPI8f1v96qBot0Q3wsUp2nxu7SMb","8258889335832f342010ca522d1bbec91370d427bbc55b2263ffed53dcf65111",1599,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQa7EzgjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["face-9804a55c89","2d5f18dd719fc823b0cc08fad9e6f40335d509521e5faaaeae2ae17e47d8d87c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HLNJVInMXlcRpYmJ5do0zKw4Qx6PVEtBa9b","a59d93514847396e09cf57c385a1f1b4fee7774b664622ed283fd4ab41d4537f",1601,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQa7EzgjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["face-9909aeeec2","6011f7ede096f55e5bd1234a3ca292b5054201c69a65df54ecd723d586f313b9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn1Zi1imojJ0EqeDCvBrNmZaXVdY97gSpOWiA","490af11d375b7242ededc3aa91677cf9ea7a064545ac7d0cf5f908edf9daa3a7",1598,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJh1k45eMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["face-994b6e9c6c","b5c9134c959155610a86ec9a96accfd6d34d7901586e761043a23c7783eb858b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH4fzdyMQvYURJhgs76VZtf9wxpMa13Cq0iOn","7c02d1f52d02aae362e5bc6ccea8377e025732642c4c9f3c0a08ade2914e5567",1619,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAgr5kgoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["face-9b7d8a35f7","014ea9d58ab707111198ef66f43c44cd5a4adddad8ac0c6c361b4e642b232d81","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqp0DJ5qdkOZgJQ8mGRcdx3SsWvPelyYFTt5V","665dafc6b835badbd6d2e84d87389e626525ead3c4d4a9e8ff9b8083b3659016",1598,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHUBWXzQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["face-9cfab9613b","c06632164280eb3bee96557d1efa77a025b00b643b4e35ad30dc134090b4e079","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJW5VLhqvszvj71yaSYC0MDOmbko5q9JAGuLHf","e9417db5096278dd38a3d17ca7679962c5a303a8dd9fee81dcab979ea30f9065",1618,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJq9BNJrdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["face-a1ae47ffd0","309ee43ab04ba2890de9f7999dedf46412cff9f625e8665fed894747aefe0703","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6J9HEADfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","dca4be3cf9f5cc70671b804a420bef062618e1cb271405267f153e8b109fed18",1603,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0zruQFG2iOewJtjGzvNcmEX3TBnoSfMDZPH"],
  ["face-a71e8e2dd7","716fb4e4694d3f251c113db90312a64edaede5ba8162a40d10f75f78ed101a9b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhapgr2MfUBdnwAX5LTajlNc4mrgzi0RJtqpM","1eac6cce52e1545485b32d563e66ea53e503ce7c92883ae06de128bbaab966ad",1603,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6AwjgfDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["face-a899d7b203","6dc6032fb02f1e8ce7e6dec775446370d3851960023fa7493978420076f20d96","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0uyFRygrYldRWJcD6vE10SjNsXHeA9pVMfQi","5a67d1e4b7c3112836126e31d99a2ee6ed4071c7b52e8d11f03b68fc4842df50",1593,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HvN3sXnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b"],
  ["face-ad4f4a1fb1","968b65f2a58c7f7cff8fdd00a5a334f285d67c3329587bd3093d75074797430a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwH7Y0tT2j854CWbaITZyegfXimvd7s16cO0h","aba5871751199bcd16f3bf05a1105914bf584f5ec67d860f18a602c796571f1b",1618,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ05wyifgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["face-ad6ab27cad","8961e2297320a28d3ed198da9e48ed3cec759271addf6019548da98747173080","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0ZtIevgrYldRWJcD6vE10SjNsXHeA9pVMfQi","c6d9f0f67d6f8d1e6804513be70fa8dcc6bb24fe38fa78bcbddef086329390e9",1626,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAac1LuSoZUC4muiGcQNzjfEndY5y1w20B8hT"],
  ["face-bb015bde75","c0f80a2675d19d773e4223ccb107854dc42ed138350f5567415f97ac56874c2e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWTSfgMvszvj71yaSYC0MDOmbko5q9JAGuLHf","82c1145db8713f068bc9394eaaa37234c4c805af6861e858c0e43efb9b49d9be",1598,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhOVVB6MfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["face-bb4a94fc43","9c13f0b80adc4de20d81b042d6b6b64dc48ed98fd9153f9fdd1fb091310f7a2b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTzWLYJ5IU29dZYJPoOKSh5vmlqatMub3EigH","67f35b75ad692c48e56cd0f3f67d9e73a0cf74d5766e1f163216931c62293d51",1629,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJv2KtgnEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["face-bcf0071ff6","3b2a68a03d36ed0bca8255a05382e4904930f21dc6a5c838262a4cccc10842f6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUL2xjvMfUBdnwAX5LTajlNc4mrgzi0RJtqp","3e189b94aec7e34404e4f06f89d4bc8635855e53a78daf3129d0b97263b7498a",1602,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZ6q3LUaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["face-be8141208e","b1665ab85e4e1737253b86ab3b64a350a09fb0d4a5a2830928f38f7428a8b913","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu1llIfCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","befd1a313ed80efc0bcde421f95676cd77a3a8c6488f2c55a6d65e1d4e7088e7",1606,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqpOPmsidkOZgJQ8mGRcdx3SsWvPelyYFTt5V"],
  ["face-c022664c70","046222b7bbc79df035ef9f4ebfa9aa6587c91ab442b7e522452ac65e2c1e758a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWj69xavszvj71yaSYC0MDOmbko5q9JAGuLHf","620f1f2171f6b9b208dc6ed1ca169127b49f56b77408cdd49db1584f597b89b8",1580,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSfm0bI3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["face-c88e5b1866","9c112f1a3b4c4bd651d848bec1b253b86d67eafe2acf172d382576e6d3e157f7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPYeEDFqIOpAoLKbZ4nW9Rsil2V67yuFwQhq","b47464d3787a8fb362d1681365ac9153a5f9d6c87822a25c4693100098e1e99d",1596,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQa7EzgjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["face-c93ac27f8d","d00bb3f275bf4e3bcef1bef6db6c8771c2e76b59effe488a10c6bebe2c38d24f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8B9vaUtkkp45TvAnoIBa0rtCf1lbyXYjVKQ2","ef8cabb7256799c5a3ffae589076a9c093465d2ad02dc4c2833f52aace9b35e9",1601,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJa4X1wUYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["face-ca9b49a746","8858853687311bfcda1c42604d083838054c911f0621d9b0451d018e3c4f1ca5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzKRkZmemvaQu94EYJs8HpxVzofny6iPtbgCZ","b86c4ed765ae52dd78c5c10eca4506641cbf88a05da2041a2c9d669c67accae0",1596,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtxNMfFPUYJDfpFXWm3nrcPluEtIZqyLkaSV1"],
  ["face-cce23806d2","c8ba6dbe8ea8b4876bdbb9695a7d7a58ccc1d70ce546737f569a1fd9e055f388","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn0kRCpmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","f41e3cd090595b5ae36a10d3b43785650f426be9144bdb2c498f22839bfb64e6",1628,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqJxFN3dkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["face-d3c811b276","c9af6eeb8ffe7711fe8c379a6f642dacb6fb09b8202f0408b22a4f712a5126db","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOq4z6vVHevxIThUauQkGJEBY3D2cPqy8f5sp","9f28196891e2c1cf951d0b027de5fe9c50e9faa7564d4838969c80e3c5de5e33",1622,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8tULHDkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["face-d9dcc0a8b5","f7e77e8ba4525a5e15069594514a979ca3dca9686a70b10b3a078dc430ddadfe","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ34wIKS8pYHJX5rdkUTfOKtvu2eGIELmSWqBx","ef42dc9c4592fe1f47972bb4f4505850c93672b5b7dc906f31e668eeca70996a",1599,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbZkjuxDAtYUndMi56GkX19q0A4PzyeIloBrE"],
  ["face-da0a1c0e00","c6ad6727411b038d196d3e208fec51b991e6fca939e3ce6324440774ec24e9c4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrFqiH7huJPmdY8zI2ptZXAoEj1c6BMKvrQOx","5f292d9780cb250493b425208bd9b744de27f0a7c6e11ecdf0a84de9f3e2cdad",1604,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVvor2wF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["face-ddc5858d8a","1d7d5f2dcdb29fb5f581fb2d6ea03d8ff936d107c0c1a0e11d4075dd088cbf14","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwiaJlgT2j854CWbaITZyegfXimvd7s16cO0h","f284ca5622d845f3adf9f4be6a7e65db61055b09e181bb43ca4cd9da11a99961",1624,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIb7G3MxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["face-ed19bf042d","99f73f54296173001ba9cbaa1e950cfe6a1e06f36959b561677322a540cc0b3f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCQwest26OYrIJuNP1pvSyz29edFtKbngjRcA","3f2f20291076856221dfd02bfe1205c630599e032edc73581fe19aaba6889809",1620,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAgr5kgoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["face-ed316b0c18","a34a2db5adce42655513641b28a23da9a07b97a291379e38bcc4ed89369a8069","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjWMGW54XzPI8f1v96qBot0Q3wsUp2nxu7SMb","461182467e941fe8aab6653e5034e422d3715fed3cdd2ff8662970eb378c7288",1626,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCus6wXyV3OvUJQExAi0bGoIZDF74LqSnHRd"],
  ["face-ed4c32b958","0e1c05d740fe8ae1cf5927387708f9d90556048ad038432160b0697f5c534fe9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxY8A8HWZsq9k0Von5rUfP6OgQ2TyptCKHS4u","13f57b789368e6bdd6a4ac0825fba6204c00651d9884f3c8eb2990ea4a0c8ff5",1579,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3ZGAoe8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["face-f1c39f1c6d","b733c55326a157178e356cac335432d6a6aacedc00441ea99fa8893ab9ba321e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpgV3n1bKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","8f6ef22b77c0cf711a1c3acbade5e3131f53530b4c4edc799c9589b485956954",1632,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrwvYNohuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["face-fad850c255","88dd78c70bc91ff4b423dcbc0cc927f757d092dd85215ca1538e9b019e94e80c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwGLQCxT2j854CWbaITZyegfXimvd7s16cO0h","a3c79d3d374a9c7e3422817a343c68bdd199550c22bffc77b8a26eba4371e647",1603,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF8FEpXG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["face-fe4bda85f0","6a40cedbf6b42a39d81f54f2301fecc2f21f2e4c282fb59b0ec5866c31fc9858","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0tMlY5grYldRWJcD6vE10SjNsXHeA9pVMfQi","25dbbdb8e332330bb2b244c71b3f3a30005620203f7904fa395d04090821fb1f",1601,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQa7EzgjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["facewear-025ad1fc5e","21f04ee19125ceb89d5de74be93be215a9e8e3f6f10af3055ffeaa0da21905d0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyEbnG8ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp","886db7b26a561052ffa1583dceb4e199f4635fe9eb129c72e0ba4d3adc81b9da",1491,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFrVsKNG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["facewear-17ed62eb8d","c56486221d998fd0f4d068791ac1f83fac9925fd19f1980801ff72ae67e53c27","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0ITRywgrYldRWJcD6vE10SjNsXHeA9pVMfQi","dab117d45fb57550f2caff0df8ad3b2ed77413bc354f6f3059c5b6646a0fa895",1570,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAaFJYggoZUC4muiGcQNzjfEndY5y1w20B8hT"],
  ["facewear-31a28aa4b0","c0737dcbb0cb64086ac25a3abacafb479c4ee427c74b9ca1b4b5022b08f27bd6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzwqxnKemvaQu94EYJs8HpxVzofny6iPtbgCZ","ea827ccf802872490005de7e50c82c02181c17c50baacec3058c012995b12f07",1524,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJW41Kp9vszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["facewear-3fbb89c2c8","53a4dc48ee26a52407147fc9fe8b4bc51f272325b6a6b00ccd05a339bdfdbfd3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qpdycO797jl4ubX8xrRqTZasyMp2WA5eLGU","a244df1bf0b9e2ce92b3ca432bc22bdbbac76efcace6ebc7e873c33bead4b2c6",1522,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ52qzAy797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["facewear-42f900d984","4539ad3b6921b11e7283fc07f98387eca8f12740af9c981a317546c2b82271e0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeBEagryV3OvUJQExAi0bGoIZDF74LqSnHRdp","51f20d3f513ae0c9c15aeab71956f59641d77316519d6b79ed90ae813bbb60c1",1496,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJInMoLmxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["facewear-4328d4d637","5dd00db200fb09ab4c437e0837024daf84868a98435eb002ca0032cef060ea0b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVMaHT2F2veAXohUuE59nTQHRJIYjtiG18aF4","ba14a2ff6e55ed23d65d1775d68d4a12402a5c70c01c7f2c1147946c9410c4dd",1492,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJypslWiukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["facewear-4c47a3da09","a42f198210b873e7cdf56cec369f900e8bd43de88c3562ba24449f28289248dd","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOHDAOaVHevxIThUauQkGJEBY3D2cPqy8f5sp","f5a4eb6b120b9cada4ba00bd67236a846cefb9fae55f0292297791cfe1f98bc8",1296,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7ddHIEgXKPBOUWGyFuM4DlL1v5HNTZhkte0z"],
  ["facewear-5716717940","3cdf51c7ca0984310a5a29dde7cfe69b62d3423cde1972303fc756b75201eb32","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIy7GTNxfOewksxBoS1HQCihpL7c42Ky9uUFv","475b250de34f0d5334eacdcc107460fe94287c4d8addac93c90488e10f4f70f6",1496,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJr9nkP9huJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["facewear-5919a532d2","4da8ac3bc32a6c082113a3743810ae144db99270742d6f62e05f3c81a110a3d7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnGontdmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","00b47843eaa18b96aca4c03209f126f32f9ed045a78326a394a3ea8b727c3949",1556,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOQg8JKVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["facewear-63068ea7b8","729cb6871bdea15803f6e9d84cc05180fd63c2340c2579826a7a81f4063c54ae","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEUrpYaLfKL5D7TAFe29bymSaPCIQ846MdzGg","ce8145ea2f3d9235b2dcc6b52e1f7f4581c5091b4ddc97b62d10a0b89245887b",1349,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGVvlzeRfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["facewear-75c40330c2","58de99c09f73a7c387db13b5eb79ee835bcc9ce4b04662340888ec9e8da88df8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunWcK9XCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8","447c258a6164e01edbd6518eee9d55fd3ce53fbc6d27f553f21734ffc94a0736",1500,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmnZmJHE4IMO5Goa7cgLxPJ0VC6lU8vbt1ApT"],
  ["facewear-7c7caf1888","855653587e558706d69ad07ef776818745b68e7fc7d6221324a1624b23837e00","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUTSPJ1MfUBdnwAX5LTajlNc4mrgzi0RJtqp","e3cd17228d7a93da99f9798cd449622807a6fa6d466562b4d9f6df462cc97680",1547,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCNgM3526OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["facewear-7dafd025f3","b1bcaee9b5e70a72475af8b444b4a17f78753200332975178ce8c23c657b6480","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIiRwpOxfOewksxBoS1HQCihpL7c42Ky9uUFv","fac7a38fc4a4f40e279ac7e1681ee04743dc97d00b356993506346bc48bdc684",1506,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlIuWaNjhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
  ["facewear-9fd03c12f0","4f423c41fda4f09697c096ad49eba12e728c2c288efcc965d00fb54b4f6d37e9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPcvgi3pKeUGyX2kj6u45AOQiSa1zYH0mqZoc","5d77817262630a1113a953e7caa6e89813350a2c41ac268d7f291f44d913c38e",1529,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HEORSUnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b"],
  ["facewear-bbd9acef5c","034bb66c2516b9ba98bac1f5a68a5258828be56a678951d74c27a493c758407c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn5L5LtmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","bcaa2b52076605b8a4907dcd4db1d0651bc250fdc44199e2fa0c8462275a18d3",1548,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxSZs5bWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["facewear-cfc7110d7b","d0b22e8bc56601f10bd2c0a83a7880e9233756d7ec2c1b5462b028bb39ac2728","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgoON4rcU9cpECTimBdjaqbNn7vQsxGR1wLk4","c004b8669ebfc5edde14d7083413908f1c71d24cb4b6dd0f789c2d083f479d89",1519,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6nxI4zDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["facewear-cffbd0ad7b","ae21a64cd755fbc64fa89756719488cf2d961a8673c8e9816819c735ce27fe8c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxYCG0mWZsq9k0Von5rUfP6OgQ2TyptCKHS4u","2d4fe4a448131a291228f51fd7218e2d3292f1ed917b0ec3e5385f1b904d3bf6",1500,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJufra0YCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["facewear-d07325c524","c40d1746560950d066eed54997bf3ccaf7fbd50b2950a096dd4bb29233a58cb8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2O9cHvnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","0337bf38772462e55834554b2fda977dcbc46d22526299b0777ec0d9340e3656",1553,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeeKxdIyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["facewear-d2f345214f","386d23e827163d0c13dc52bbdb3b991bdd73391215c81ee1dcf86cb789d0d355","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJImJDnoxfOewksxBoS1HQCihpL7c42Ky9uUFv","0959dd22031ce06bceeb2de0977d635002035083e985539f3438a4a6bca6e01d",1124,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtqdHuEUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["facewear-db8c1a9649","72d3b8ee110de36bb50fa4913fa7c826f453fcd48838f1895e69f943fa1b482c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOLdA0nVHevxIThUauQkGJEBY3D2cPqy8f5sp","9d9cd5e92a3ccfa5f2fcab6e39ea9d683ed329cffdd5fc4adf9761ec09ce854f",1462,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyHS9RXukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["facewear-dc17a29e1c","952c633b4ab89dce2ad72899de607a4272bfbf9ba818e7c40623204ab4e49ad8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSOGX7R3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","78d918e63a828beda39621c8196114555d59a67ed269bd03dbc240fc564d3c0b",1318,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGg8i1PgRfoVrha0LP4mAS5KM7wtiZbUNXJxd"],
  ["facewear-de6113d5af","0601ba0644fdc7409fb2e2e997a02a2413ffbab7326a4c522a94da7c6fd3aac5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoYB43SjZ9MPZpHJ7VliuEWDfATdxhv62SXnm","f8c43fa70b80dee6df1b99e7d54602ab74849b8318b63af47b8b51d21f4806b5",1514,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4NgDBMlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["facewear-f0854a49ef","aecdc9c07d06691bbbc8eac9b9e708345b1cc91f6e4a39da2a07b6a038e2e772","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQoinpxjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","7bf3085e67b0f123f1e39841d7057a2073ed313cb90a77d381b2f91df294470b",1340,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoyJ684Z9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["facewear-ff0d61e45d","333fb71a2d73ff40af72e3c0fa52e7f346729bfec136663e30751078ced1904e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRKlVKN0udmODoNtpa0FMcwI4k2Eq7nJhyvjl","f567619fdb538aafef63f592464ba9c4efbf8c7295789d9e5251bf2555efdbdf",1324,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HEsPO2nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b"],
  ["facial-hair-119a0467b4","b362f37c875bf232c429a18746deb230b416fbd210370ebb7497a72531e315e6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJb3Ccu8AtYUndMi56GkX19q0A4PzyeIloBrEa","74b04c12dc241a06a9e0ddebb5255403eb15cb298350d61fd40013a3bf414df7",1312,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtSxO5aUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["facial-hair-12125bb5a1","ec2ac020604168443d953d65da3889e91ad0a5bb21382d6c3e131d0fbaf1bab2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPx3XLnpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","e46c4f25a4b12a5ee3659ea9d447bcf218c8dd8ba74d6ac6e8d18899871b8682",1139,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMsKlQGrWYxAsuC7ofQn9pM45OD0ERqkdBXJ"],
  ["facial-hair-1e7afc3ddf","0068898084033bae73a6a33076104ba62d06d2302249dd3dc021a6641469274a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJS5iDJn3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","6b64c9f99ea0d4aed54c1b49b4ec9a3ff9522675caedeb949d74706aa3f1fcab",1114,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ39zrZNB8pYHJX5rdkUTfOKtvu2eGIELmSWqB"],
  ["facial-hair-219a8f1e4b","6915413f6e699d434aa6c4a379df839002639355f16a46e46b6e8a39c5f85408","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeV3c8IyV3OvUJQExAi0bGoIZDF74LqSnHRdp","532918ff935886845175bbfa05119460bea655305b05f109af28673164dd24cf",1288,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSkzMTn3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["facial-hair-25b3179928","7d28bd2b91c7da635dbcb2739fabafd344fddf63eaecc19f34ebb113f6a1617d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1gJZqJ6bo95WClq4K0wxZUmJcvThgdVenO3P","f1fd8766c1d93d59c0907bd36a89154305bcdebbaec85a1cb5ff87d9a1e3fef2",1314,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzjKSZnemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["facial-hair-324a8ee267","c7d4a1841c3fcb867ee3c218da1c2777d7fa201a9b6f4acfe168f9f36b5003f8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjrfLFwF4XzPI8f1v96qBot0Q3wsUp2nxu7SM","f7ee2a81bf5a8c41fdf4c07fc77232a4519616b05df2a131c4cabe472cc94056",1115,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQltLCTdjhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
  ["facial-hair-3a2b9cf917","9dfa1826fc1356dba4bb3d50fb9a775b3cdcb174097281749af35161c1e0a905","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYi4NUOMAlNnPZ41ev6fCGcFK3hmjX9I8W7dS","8675e69b971bc65f4a471e839b7754dec2368899be0e7b757bf71862d6915ab4",1133,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGg83B1ARfoVrha0LP4mAS5KM7wtiZbUNXJxd"],
  ["facial-hair-3d34587e94","47728f5dda12773508ec7401b72d2d1f3ae42af3fadc523da3a5b362e7355827","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbynSptAtYUndMi56GkX19q0A4PzyeIloBrEa","f7fd93a84bdfa3c00b8d30865bb056607e04ea8619a2d5a3068a9e298c1d1bc7",1317,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3IyE6t8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["facial-hair-3e688d45cf","5b542461bd0a1029c8f86f1d11a876363869d1dc6cf0aefe9d6056d085f541a4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmrofeb26OYrIJuNP1pvSyz29edFtKbngjRc","6ec1c3611b6957beb7fb6b2a11689a37943e4ef6fb28595a26fa365d1eafb41c",1137,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGg0MCQQRfoVrha0LP4mAS5KM7wtiZbUNXJxd"],
  ["facial-hair-4883a03413","5ddcc8fe06e12596a493a40a8a625706e5d63e793c1185892eb748d404fba928","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4KEqGPlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3","b1c8ce58146dec4ade7049f855cadae7ae54c004c07ae25fafa1f421822ba9d4",1295,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0MsKeUgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["facial-hair-51ec86b55d","a498fdfe14e6fcc14002ec14f2cbb3862f05103b4f39b4d82ec314d6fabee152","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeC2dR4qyV3OvUJQExAi0bGoIZDF74LqSnHRd","bf49726286f14edb47583850d8d0098064bb64f84180dcfffec2633fd85e68e7",1139,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTXdD1XR5IU29dZYJPoOKSh5vmlqatMub3Eig"],
  ["facial-hair-6337a0cefb","61dacfef69695df6abc1cc88e86eb103d8bf0258be0560039534bfd8d28afd2d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOmF6chVHevxIThUauQkGJEBY3D2cPqy8f5sp","918b1dcf8d3a42573ae43f4d8d27fc7c2da7888ecb2627c53666a8322846bc60",1231,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ1sIgxjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["facial-hair-69d0a7c875","b4e1cebcf2e5dae27936ef29277f3c4bf0bfbf075298679788cba565147fdeb6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRlBRqT0udmODoNtpa0FMcwI4k2Eq7nJhyvjl","811171170a840ea1a11f72bc315ee869640b9fb08938412bf808833da7666427",1142,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJose5mmZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["facial-hair-8f664883e2","1d48f0ef6a22662872ffd7f42b565b0a78b26daaaeeef373fbab3f25ece6bccd","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HHftUjnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b","9cb0adcf9c3a0300b1d76f1b289e56d0967ce861852079cb17986fe4c9e6458d",1143,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqL29iTdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["facial-hair-9529f249a0","0d701f91611043e53f03e8081c741f62e33c9d82025ab5bc62b7183a3a5beeac","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJO6ryPXVHevxIThUauQkGJEBY3D2cPqy8f5sp","fa34a8fd76c8ecf92ba0b6280ad871420675a453d6bb1b18f75e02df39de32fe",1316,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ20jvZXnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["facial-hair-b7a243f3c1","f5b2971d958313502936660d3eb30d48c4ce1e20c0af78165f7d6153dbaef688","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu3JbUtCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","6f5cac0d603e3731ed7f7cd95b9f546f123cae623b082c387de31bb4ad38ce5a",1312,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuTLZVOCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["facial-hair-ca2f2e3a4b","bd254bee2a0dfbb694e27890509d73f71b48356c48fa5321551d479eebd2724e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJztAzNWemvaQu94EYJs8HpxVzofny6iPtbgCZ","57f3cb821073189e8b6814c1e3023b533e94cfcc1de8662acb9ac4ad05f5276d",1289,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJltNoFdrWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["facial-hair-cfcc85a95c","bf899dea2f1c1e9174553b8c6c97b9f9c2d92af1669560363d227d066010defa","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCbm4Ih26OYrIJuNP1pvSyz29edFtKbngjRcA","722c1172a6adf333be06a0f00c8e5d6b212102bba8a100be011957c2a2479a20",1140,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeg7l2MyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["facial-hair-de1a02c754","4c7f0cb506db8b52bda88cca3b505a29d8126170854a97d13e91d80637e0b966","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunrmHOtCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8","3d68a14db88d4520c43ba613653806e3cb0a7d9319a66f661dfefa7a7ebf35bd",1144,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJT0ehai5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["facial-hair-e09f21b2fd","b8ceb351f44b7e25dd29226d9938b0580a687c553b7f7126eec6cd5c81771ed1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ62e9zKDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","12a68ee447c0eff397003fbb74fc9d36ef343fa15290f51f808f68d18997ac67",1136,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHd4PfdQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["facial-hair-e1d82fae84","5662d05847d18eafb54e113f8ef1a7cbab40d3ccf14b2edd83a88e7cff09d5b3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgDFuoRcU9cpECTimBdjaqbNn7vQsxGR1wLk4","db315826d68a0bcb927f6a1760334fbeeaf0170e981b1c577f9b2a9543fd24f6",1308,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJza1EwNemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["facial-hair-e5f850fd49","87c2fb579733c55a3105ead7a8d10a29f0c37c1ae554e35060e54daec828146c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQraYPkmojJ0EqeDCvBrNmZaXVdY97gSpOWi","24b8e5cbde91aa8c4c8a79d836780068eb804c923b829cd86af4228dc5460e80",1317,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnL4xkpmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["facial-hair-effe118bc7","9ed0f598f01eaf68144a543a2c882e4eb025436b467f1f4ba09d48a62c7741db","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxRXnQ7WZsq9k0Von5rUfP6OgQ2TyptCKHS4u","aa59302a802fff8f1dc0129a5972ef8a563096ba73825ed47172e2cfc2f27496",1140,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbDZiXrAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["facial-hair-f471dfa0a1","f54082f431706ea551617929c3070a0441ae6d88fac1233d928a615bce911d4c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7m3Tn7XKPBOUWGyFuM4DlL1v5HNTZhkte0z6","f39253abab1ab080788f935f292de157d5a01d1e0647ec1beece9765f7435aab",1141,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyZWYIFukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["facial-hair-f7aaf985f3","8f0a3fe1059a083c311be6ee5d09f4e3acfb533b7c384b9b5d05215dc422f4ef","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHCXSz2QvYURJhgs76VZtf9wxpMa13Cq0iOnr","6a86fd0907e5db6099db428f92f6a450a2344b8792d881d59c99f4f5eea675b3",1317,"beard","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTXaH1Vz5IU29dZYJPoOKSh5vmlqatMub3Eig"],
  ["fan","1968ea4a5667773e6734b1a3a0e9df95b72367790b1e94c7e522906a9c64de38","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOGkkbxNVHevxIThUauQkGJEBY3D2cPqy8f5s","3c64a22929b33db95e97e7e821eb514ca693bf3e127471ca045e9025036510a8",1674,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGg8qrrIRfoVrha0LP4mAS5KM7wtiZbUNXJxd"],
  ["flail","6558dd9dbdd0180e7c64d816c27513332a92c8900dc0d8b88813666f34091267","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJooGy9kZ9MPZpHJ7VliuEWDfATdxhv62SXnm4","cac8d603e757414d4366fbcbdc6cc56a029c74d5060c31d6b32374567deb0ffd",1724,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAaOs2M9oZUC4muiGcQNzjfEndY5y1w20B8hT"],
  ["footarmour","667fcfe829beba776997103a7a89544590f1618f008c6ddc975bf997eb6118c3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJh38iDWMfUBdnwAX5LTajlNc4mrgzi0RJtqpM","3673ba339e8865945c024f4c4e9a0f672988e9db5f562505cdb79ed81e1ceb8b",1358,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQhNVVNmojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["gem","b04d8f95666de30804b0e0a52157c832cd9aaf34a7c5928883e578c57b3daa41","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqDkO27dkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn","1770c3d7918c87b0284477047a924b34f9fd4a01f12801f0145529e8836b80c7",1153,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJV4uahOF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["glasses","e8fd47d43fbbf38636d6efd607550fa2715574500e97fca9f7b649f80d11f600","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH4UMdh0QvYURJhgs76VZtf9wxpMa13Cq0iOn","42375f67baddb230fedff09f75c8e3cab9c1df48b47cfe8ddd5c08c672f9cd74",1468,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc8zruZoSnxBpQqGNDcTHbLmYz8uXAl3oa54t"],
  ["glasses-shades","f605a4ad914038ca7e45705aeb2bf851efea7a7b0bb55b0b2556659b5bbb946e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HIw3ehnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b","c2ab5eb15d31214b972184fa1de41a84c469c7c101aff2c015cba269e81e83b5",1472,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWno9Ygvszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["gloves","9490e7391ae280b4fb6156f7d0572bbb93f238170f6431238bf839948e02ed75","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4kLqKclYIif5CL8BKvMsOh2ZnmS7yHt0jTD3","c7ecd220c7a60b229ef1b28e37e7832e778c07800a83b327deb895d281c30b14",1357,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrtiqy09huJPmdY8zI2ptZXAoEj1c6BMKvrQO"],
  ["gloves-00572853cb","f5f0d137d0653fa2265a339408b37ca2205846ba5a223ffbc3460a13dd5e7fcf","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu3naOWCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","29f1e813cc4c596838c233e937c5c9b5bc328f4c28cb0570f98b8df577e83cae",1657,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmXyqJEHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["gloves-1c17f4b28c","93dbd1652f77355d7f40e5d7d9b065d5833051a25e41d3247f761707f5d4f97d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1TOrny6bo95WClq4K0wxZUmJcvThgdVenO3P","43a0161f1338575f184610295f94ea18233ee53cf60d05b3e5525100bbb131ad",1686,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ55qsdH797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["gloves-1c40290da9","4c398be34bfc674ae51f1c88f2500e3bc42abaec12500e06678a7f2965ccef96","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuycvqGCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","7ca404781464f8477be930f88bd153190a370ba1df5ee2aa701e49f1c0cf74e1",1683,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2lmgh4nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["gloves-25562ed69d","f911ea6e87dc3abde565e7a9e25f7f07fd8c3c80265b80e16a5a2c7cc817b0e2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmmjCb2HE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","422ea0d029d27accd655c20a3c25cd948b340bce7a453bea60dc9d84aa748b85",1400,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVeTPW5F2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["gloves-2c237e7ef0","7d0ec0ffe4a2563da678b23e7defcca4a1e26c0b9e42e424bad54a5f1b3c08b9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHcY11WQvYURJhgs76VZtf9wxpMa13Cq0iOnr","e4c31a30a6e5ea1407f589113384c50bdc7bfe068f679c860b5f06b404ca1221",1683,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjQAnjdHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["gloves-31d9ee749b","0b400c32851916609bf3dfeeaf97e02ad2cba76dafa74a7ff1d958ac26873277","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEJIZMmLfKL5D7TAFe29bymSaPCIQ846MdzGg","57ef8f44ec136c7bed8a9739cf7ecd23434fe350ef06dc89238202cbe33a1ea3",1639,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe2nUd1yV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["gloves-3540d1b482","df41aad2510f7eef45c2be18dfc6c624553364462d899042847dff791c052935","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQIjlSFmojJ0EqeDCvBrNmZaXVdY97gSpOWi","0870dc4673be059ce7df13e3c17fcbe456fb3f81a3efd63be59cfdf6c2a8021d",1657,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQ7J2tmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["gloves-4908ee852c","ca5d561d1b516ddc583bf0fe3740c2c12ec4a272f64ce2d11f89e8e866a0ecd9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzxPf4HemvaQu94EYJs8HpxVzofny6iPtbgCZ","3d56b2111bae35ddfc388dde241a61b5d75960a21370723167fc80fa8fa7f2a0",1636,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeHmzQMyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["gloves-564c192a68","abc48f7293dfde632c4d49c0f7875b22be704595b47fdde6ef741ff492eb50e9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2pyjZgnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","09db2b3f2b9fafc5521d202002818eb825b223d5d87f5b745aa63e18d3a85b78",1390,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSHxNDN3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["gloves-5a49182cce","e154b3d5958a0932a300a7b0fbbf3213eb919a73420de54bd090de9728f256cb","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIAHecqxfOewksxBoS1HQCihpL7c42Ky9uUFv","de109a8dcaf0f2874e9e29d7f149130b15b14c96b9606a27a3db0847f0516022",1689,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZxGT6maYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["gloves-6f2dfdcf01","8ba1da9ecc8d2696c304dec813a8b3b8e2db28296515b5ef757d1863a60c7e65","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJt32K9bUYJDfpFXWm3nrcPluEtIZqyLkaSV1j","3b7ef1b77082c22bfe1255d4bdb4c3dca6bd151fd422e287717577aed7d7b080",1679,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmruu5RHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["gloves-712b8ed734","69316faafde2766987fd63150ced2c8d6f41eb6d344a6f0429c2a0daba688871","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXAzhwfqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv","a902cbffcac0387c57c875d0186f4e2c373ee2a4870e467dec8cebdae56f3ad3",1507,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJphcTlnbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["gloves-914fa1734b","89f60e58241a5b1f1ffe1403b7d077ca15bd7e666f60056566d91567fe4923fe","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMAjdNJtsO4cexqW2RDgkE3zZbNXSFGitmnar","84592409e7c85851aade98706b2d5352f4f30a205b292faf9f5292550342e845",1661,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAbFGKWoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["gloves-91cdc2cadc","64cfc098f86d5f9ce30dd3931ead2fc5cd2ee8788faa2c2a70cbb876525cda30","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSk10mRt3jWrEB7TyZlmpoAxMK5Qi16kNPVJu","a5d5d44724ad73df701d366f30b0a93a7c90bfdfc949e1173197b2cc001ca80c",1637,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbUZv5DAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["gloves-9c4435c2dd","d66a641e56bcb9058f3545b10a7109a1e98bdc28dbfb5d7cf7c97decd29b70dc","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEEwrJ1LfKL5D7TAFe29bymSaPCIQ846MdzGg","e8beb2fdaf5b2966716064d2de9f9de1a94bf7d1034321424d2ee1ddcc839a91",1410,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpoASzK1bKBAOsGCHyl3Sk0mZFrgWPUdjMJ75"],
  ["gloves-a4b178f0c0","4bac0d7e4a8e8d27456b4c0d0d2e6740534508ffd48c1f94d1820712ca895932","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnp1rp1mojJ0EqeDCvBrNmZaXVdY97gSpOWiA","fc45c22631848e056284e75ca53e32938b3e258c23c6f7c345c6a6de89aab0df",1715,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ6YXtRjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["gloves-af04933dce","1b88d3ff225ed0fa47cf24f4e15bd2a29b02722aa81db594e53b2edf2fd35ee1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrQbq8ghuJPmdY8zI2ptZXAoEj1c6BMKvrQOx","c6d33c9323afe51aca7e7d4b510e5b7dc5c295a4757ef86cc17c74cf6e95f423",1480,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMzL2EAtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["gloves-afa57ce331","f6bb1c0b10f502ba03f5995aca4628d953eb3820d80436f6a3ae4db72a3bfa26","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8BDjBESkkp45TvAnoIBa0rtCf1lbyXYjVKQ2","9b531660c8e2aaacb15ed2c44fb9f7713016b76083da1d5f8fb6e616ff8c6139",1379,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjtpABoHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["gloves-b48d6d735c","6b8502809b79bdaf8da9a33f82aa19f47c210ff92598778bd86340cb71b2c0cc","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH1HqMWQvYURJhgs76VZtf9wxpMa13Cq0iOnr","1ea53b1005ee6cd4e13cdcaa34ac2eeb3f0822a105622a1437790bdd3a9bc845",1664,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7kRzzuXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["gloves-b79c51c5e1","986443890b0e6c7301a2057fc77dac17364892e9b8bf89192819607ab3452854","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmxWymnHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","2171fb65adc114e81a1ecb0c9fed50ff0e87327a88eb7bd6b069933e4551eb58",1685,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7dacqslXKPBOUWGyFuM4DlL1v5HNTZhkte0z"],
  ["gloves-ba17f97b11","00430f85f9cc518ce642e67d18139a0e6a9c09e701be835ac650928a4a29cecf","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuVn6PyCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","71848b15a82a6f7e392ac6c1fa0f181637957e65649eec8ae285e2d9a51cd796",1549,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1N553W6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["gloves-c8cda64bcd","3ff278d24dabd6b9c2fdaaea818b451aaa7967a41576854a59ad72674f9a0c09","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3uNnlJ8pYHJX5rdkUTfOKtvu2eGIELmSWqBx","13e5c87fa9f525db9c53ad287a445da76236b93bae3ff4c00ecf89438ae2d1d1",1462,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyzv7KOukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["gloves-e17f4dddbc","bac9d9608dd450c578f7cacc78fa159ca9c26e376b149cc522ff4535cc2c2ba4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw1rtcpT2j854CWbaITZyegfXimvd7s16cO0h","122ef33165058365633657b8b04eb4c7ce250173b7a754ee9b3d4f429b047d28",1657,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8O4nnakkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["gloves-e5a36a60da","e0adc1a01f7e9509deedcb535c541b35acac62a00353b0c7174da23b1144301a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqpo5XwudkOZgJQ8mGRcdx3SsWvPelyYFTt5V","617a11a61bfbcb26f893fa2029380279eb84862f3d3c4644a25468dccae8cba0",1637,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJucUWa3CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["gloves-e8583b2082","41b3b5b22f2d035c2c676ccd85ba988867dd2b3098ff31fe1b036dc35349bc6e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWMidwdvszvj71yaSYC0MDOmbko5q9JAGuLHf","4451acec4778aa1e95508f2c4a75ee636da804d6157e869c8d6a248ea55887aa",1329,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEJJU2gtLfKL5D7TAFe29bymSaPCIQ846MdzG"],
  ["gloves-f16b5691f5","e552b1433ed1049a84f22e1be00a993833dc0ec5c5f52dea2c84eb898de8f2dc","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIodJcPxfOewksxBoS1HQCihpL7c42Ky9uUFv","b4f2c1a9ed0bed32eaf2e8a065f3be27c1d5737d3a24b97e9a428e00958947b9",1686,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEUdc09LfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["gloves-f581e1c010","59431897e18b537a3d872d65d351f31426885bbe55e14a71f505e4c35d831bc1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPZ506gqIOpAoLKbZ4nW9Rsil2V67yuFwQhq","b32339ee2306fbdc20bd0c06ace4c687d34abee267d57d0225b33ed49c7ffbc9",1376,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnrqjnTmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["hair-bob","ce30be3007c9f6c947800b1e11c2e5366fb789d6d4136e85df11e62fe74c07cc","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAnwra3oZUC4muiGcQNzjfEndY5y1w20B8hTW","23d5c07bbd87838a22a4757114fc5c7bb621e20949ae82425e5e10cd3da32961",1270,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxEqlb4KWZsq9k0Von5rUfP6OgQ2TyptCKHS4"],
  ["hair-braid","1862896bf85d7c5f2ec9c996350f8f80378e263a6ca027b712d846e62b3ab9bb","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuMXW49CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","e69a8104aead8e8c5ff9ea94ece7a97aef70f212db4d70d12bc48cea93b5b5b3",1122,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ84u4Etkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["hair-cowlick","38468994eb6462568871b6a9a8ca2d270d481e51f6181f364abb8b18de89eee0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmPmLzoHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","b03b7696f2b45836ed4d17b93ad888ca89c31a50f501b1d66694f2abe1b35e02",1086,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeSY51syV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["hair-long","11649e8049c56b01bff4c5cfec6d0ea775f8f8953cf4a24e2553eddb6c7f376d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFe7pjTG2iOewJtjGzvNcmEX3TBnoSfMDZPH4","43eb35ae2cec9ad4f7b1ee5622e05447e1e665ebebb86f034b58b841691d8de3",1310,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDjsrn0zEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["hair-messy","6a07a86eed12b718edf29c873b71956eaf995f0a8f18738dcf5b478399af1ae5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3jSbGV8pYHJX5rdkUTfOKtvu2eGIELmSWqBx","7afec6970a51173da2805b18d8cba38b5c59acfaf9bfea32f60ed0352756fc9b",1106,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJItnpiBxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["hair-parted","f4df2d9f18460488d1799dd587e3428ceeab808193899fdacfb9e0679f1c65e3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJea8aVkyV3OvUJQExAi0bGoIZDF74LqSnHRdp","1eee454057634f368a0e8381e9fadff2063589b348404813c4d9537b227f9083",1285,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFIQVLBG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["hair-pixie","a57559a92ef1e07a20df3be88849ecec7458357738ea077dc0925157e26a547e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUjYEgSILCIhwPniJ69VxpvAbTDWkOyGzS8rM","ab67bd7a0e92313ca560c844425a48b5697d21e8199a33d4930f538ed2ea2ba1",1102,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJavZy3qYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["hair-ponytail","5ba50deb2dadbb657d9521feffbdf120806238c29803cd89a42d824678fb97eb","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmn4g5tHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","ba4aed276fabc25ef01f13070fb80b6313787a0f40c0dcac6f384d8610dcb788",1255,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxl6sk1WZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["hair-short","8ea448b598824f0fa20801d96ebbc45a23a6c2d159a80bfdeac9a4aa3489fb65","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPTNP86pKeUGyX2kj6u45AOQiSa1zYH0mqZoc","ef34296e02fca07cdedcac5f0740e1e94b06c10fcb18429d59a69c9c8050cfb8",1285,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwA5RaqT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["hair-tied","baf3bb909ccdfa70f8c8e0575f20cc9c29c89a55efe0cc1aaa48e0116dcd172c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDGnVNOzEwoh0WXMnscL279N8ayVQUCbRzS3p","c1395ee0139bcfb8a4cc1e84493d307f9f244d0032eaa1001dd9bbf3c34b7058",1100,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrgmki8huJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["hair-topknot","f1702eddf08d008cb362e368cf116780b89e43bf3005f7ee3943cc9b84eeb1e5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSkgxBU3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","1d361953e33840f890636dee6c2731003294bdabfb410ba7ae19797fafcbb7a7",1275,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw7dqonhT2j854CWbaITZyegfXimvd7s16cO0"],
  ["hair-wavy","372019c60989fc3255541d3b4529100ea76bfb6f47b9735e84f60ffc5cf0010d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg3DRTXUcU9cpECTimBdjaqbNn7vQsxGR1wLk","abb6685ef5b9e43df84cfa4d390dc8b5f8bde0d51cfee9ede5a3acd64207f345",1086,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnOilUemojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["hairstyle-0f0698794a","0ddcf53a8dc8bbffb237d5984a028cd8f91a939f7496d83c6e42081ea09bc76c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlenmhwrWYxAsuC7ofQn9pM45OD0ERqkdBXJU","b6b4cae53016398ae3c14fd472088ee1a1a5640f9db2851837998e27aaa44f28",1307,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOjpFJSVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["hairstyle-0f8b267b6b","6b3d937d4a871aed634e6245a5c9ab863b3c72137265c53e7b1a371ba37241d0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXzGt6MqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv","16e68dc613ab2e422e465c892763325011a83e6d65c3cacb47d6b0f529447918",1267,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJx71L0dWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["hairstyle-17b4801af2","d5dfa392dfe285e9d266ada25895cdaea1ac63ff1d533ec84fbe0d8d4bd8ad48","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1l4goF6bo95WClq4K0wxZUmJcvThgdVenO3P","dc46bf2ec1e1cb3ca85591888be6e91291afb1f338b202bc40e7513d1099a9f1",1278,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqON0hsdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["hairstyle-1cfcf00a94","e1d6aba1e33a45f43c3348f50737f714cb81cfb3c74af815e7aebf3e4318c502","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuNYVfZCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","8548f6f0130954408cad2037cb48a84a85c4ba02a64706f59fd8af9973810c78",1305,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbKyMQiAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["hairstyle-1dc4737040","67227ca5a928b6e1ed77c3025fc5c68dbbbf43213103b6a8a84876a33c971d13","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQQJhy2jhzBPya1rwfCIqOTU0cV5xgsMeo3u2","61fad0823256d34fb8cdebf46201ab5db1750b2e227df6d4844f13bd0ebe8985",1310,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdHCLUkP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["hairstyle-21721c1e13","1813322636ff3d14711cb81a25b3b30ed7178eb7a3c799a743bf43ffe3a8bf09","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmuGVndHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","bb5ab1057c31fd4ad5e0f1abd9c28a19f4131fb74a402277bf555d9b2c25014e",1260,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu8xR8ICyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["hairstyle-303aba658f","a966d880d08e7739e5afe53f36073301f80a43c45ef1970d12b35cace31e18c4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCCa5kX26OYrIJuNP1pvSyz29edFtKbngjRcA","d2e2a46572311a59bada48e6cd77f6e3e263fe93fd73dcbf610a6621ceea7fce",1303,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHZflk8QvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["hairstyle-3309a15239","77957cab6293145f269dfc8070ecfc753b94065d18295047399538035102ec73","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2a8wJznMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","c546a9784a53da9de4d376725a83041fa4fba62a8fac980933c09c261f2e0d91",1136,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbrz8lqAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["hairstyle-3b07c99921","d9b8e7d4f49de1e83ddffcac22d653cd99f6ab6fec7d46eec36ecd5005035904","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HmRP98nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b","9616fa6d372b30e14d807ee5ac275125929e9a869bbcae8f1f9bddd5e41e9fb1",1511,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtxoOaVUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["hairstyle-4368d38073","150d8f956c17299d4b9b72386ec7fd5ce354f701ac627fca1a63e397ac277bf1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGggL3EaRfoVrha0LP4mAS5KM7wtiZbUNXJxd","5b68ac2ec9042655666fad81a6250f7219867195bc2697e18fd59b45b9848a33",1135,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8al86ckkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["hairstyle-484f0b39fa","2227b48ca80cab4c49979f8b536fe62fd921f0dea4632badb22effa0846720ba","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdzJfFgP62PI3ciLaYzgVX8FopBADxSrGmvQl","ea9e9eeee6dc8c8d11c9716f66f3b84008ec02ad7bb1d3a48049b932f352cb96",1304,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH66NGGQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["hairstyle-4b31ae03a3","13c8a273962090253260dc56e8974eae6c3df72c2abc259dc60be73b36928d2c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJT3PnP65IU29dZYJPoOKSh5vmlqatMub3EigH","a69ea88c43d044a0180cac15120d5d5b4af469caeeb2714abea8c095f5ec0f95",1264,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuCGlYOemvaQu94EYJs8HpxVzofny6iPtbgC"],
  ["hairstyle-500b97d6dc","0c2afb015caa4cebdc921796b677725a3f9d26ec83f64eafc8cf9f4b5344715e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4LuLkQlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3","ac69ece2e77aacd7560946d02ae41101571c982e082f1f19cc470b87b8d47b52",1310,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJve3dc0EmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["hairstyle-524853730a","80134b002d7260f74f09b7f42e3e0e719598edd5984271f944853cabd3267c4f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8duio9kkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","f6fa47ae84f19bdbe10ed9258e10bfe5a2d5a60c3fe8c76a5e1d6441b52edabd",1279,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6KHAy5DfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["hairstyle-5e22ec20ef","6c7521caecccd9f56bcee1e087bdee8691d45fcfbb4b377db397a444e3588650","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJchhxdCSnxBpQqGNDcTHbLmYz8uXAl3oa54ti","4a00a3952ac977dd1cd9dbec44a11a4ba295679cd80a2b5a4445057fb0d71a8b",1308,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJX9Yd55qIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["hairstyle-5f92d2db15","3c51db068c83a9cfe11a1ac28bb1dd0e24ff4bbc9fc8492b856433fce8fc4f34","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwyMsWkT2j854CWbaITZyegfXimvd7s16cO0h","3bbf43054cd1f2adb92a4e881aa6ec2bee4974b29883e71c0dc9f754843d2b06",1304,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJP9OPbqpKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["hairstyle-6e7b546d17","288ffe5dd19fe4817046eb567fceadef478c9683912c3fec4173d39e00b359b0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJt7LoFLUYJDfpFXWm3nrcPluEtIZqyLkaSV1j","caab3cc9d3c0a5137097dab05940a372ff1acf7f2d212b9285f25820fb8226aa",1291,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUWqpojiILCIhwPniJ69VxpvAbTDWkOyGzS8r"],
  ["hairstyle-6e8a5a79f9","2773f4c2e58691d845487b900f23fa9639bc2eb8da1220dbd60b026cd9bb398e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJno6hYxmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","03da430de84483b7d92ac8050fc1dc47cdf67ee5e47ea4ad261dc0ef6f93a84d",1289,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJerROhlyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["hairstyle-7251f8a3b4","deedfeafca7ef70c40334bca5bade930268087861fdf187fa7ba09812fb13aae","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHlT3U3QvYURJhgs76VZtf9wxpMa13Cq0iOnr","917e486294157d5a2b949591594c41db22fe72cc1ae7fb6f60d9c811740233a5",1112,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbl3LTrAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["hairstyle-8364558bdd","45cf33fa66f179989972447c40177c4806fb97c8c4a226ec14d7c48344f80430","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbafvtCAtYUndMi56GkX19q0A4PzyeIloBrEa","99e622cec089eeef20dda77885e1d85ace3d2a47cbe9b7e88b9e2581b9383d21",1123,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6euZ3U1DfT5pyNCaUruzhPtAJqb8Kj9mc1nl"],
  ["hairstyle-88aa5bb834","a64899cdac0314217c53031d68df92b28d77c72e8ee71a09ed27a3314d889386","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzdhsiFemvaQu94EYJs8HpxVzofny6iPtbgCZ","c5ccb21ab3b37ce63fa5a54ef6d8fb1fdc88575c31a0e84a4c9522d7376ca236",1305,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQll89qEjhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
  ["hairstyle-8ce97878bc","719c023d7c81107a05bfe539f44b80c6f2dbb30ecd8f2b5ce8e6ccbd183fa742","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjQtPsNHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A","cc6650bfead0b3faf07494771f1e74376e591f8fbe0c16b9511aa3ee6fe1b970",1302,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw7GkXysT2j854CWbaITZyegfXimvd7s16cO0"],
  ["hairstyle-94444cd664","1ab0bff8ff934d2f4a6cc122f72946d67d1907b320ae6aabe2032ba4b7d36311","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUWT5kggILCIhwPniJ69VxpvAbTDWkOyGzS8r","c9f3f270ba4386feaf5b6303ef470fd2a896e94db55fa779afe70823435bce64",1284,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdeM5wMP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["hairstyle-9ccd189326","fbf35c5d69453667736e9247db9e351795b5aaae60f42667198e194f8e4aed31","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqIpyfdkOZgJQ8mGRcdx3SsWvPelyYFTt5VnI","3c5e1a56e463bce0a814a5acc1efb4eb25ab5833ba2c26b87baf593d053ceeee",1129,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6MkGFXDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["hairstyle-9f13fc1228","07ab4475c71fbcbf8b12d5685f33a3024071acce13f48b9156dc912b6db75c98","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8titOSkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","59728e3b957624baf41b145b2b05ffb700290dbfde32e398ed981c83ea4d4470",1271,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuoau2cCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["hairstyle-cad21f5771","c10e29d77b0b2d5b43bb3bd809a5fe91d6024a191fd31d7a856703f553a65129","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdfrrx6P62PI3ciLaYzgVX8FopBADxSrGmvQl","5b0e0962f7d1f93a7a9b93fc29ea9b902c9f6e31a22ef727957bc513b4e628bb",1306,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvnjRB9EmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["hairstyle-cb8ad056d8","f80edcdd0fe6b34317338a51fc9e7604d57bd66c49254dee75cb570f9cd9b147","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIkvLIbxfOewksxBoS1HQCihpL7c42Ky9uUFv","e83f6223f8cc3201eaae2928b33fa0ad3f90049519360ade2adf5fced43d144f",1301,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUBcPCMILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["hairstyle-d76aa40f87","ce1300269cd2f6b75e77ee8b994edcb4053047877686f706b1b319b91e2008c9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxAPMtaWZsq9k0Von5rUfP6OgQ2TyptCKHS4u","8e9fe7a72035b3082542cf3758075f9b332bc0274af316a914d6297c4e7c917c",1286,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJx26UX3WZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["hairstyle-d9e536d1a4","ae971fce75bdde4bc2984f0c9594b1732cb0f2ddc4a7e17de61881c967bfe60a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqpc0knidkOZgJQ8mGRcdx3SsWvPelyYFTt5V","5db7f7388fbe3ba2f3cd5e94fcd22c62ec8a9f84f68599d98666d1c90b6a6007",1127,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5j0A4m797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["hairstyle-ebae4419ab","52c5efb49db05e1f566960ace8d86b8d487cafb7330236404eedf4c263dd6c9f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZfJR3UaYQrBIUTu69nkMxWmS4ah0O7LVCp8b","ac04a797ce8333769cbfe94695d2d4e3223450d27f81324d37f7ed13333aa5bf",1279,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgGAuDhcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["hairstyle-f2ef8f82b3","beca0f4b7d6b7496928b2eeaf5d7cd11d43229e1dd00208aca1caf5b9d408761","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPSxyARpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","bc59acaa9c43ebcfeca25241f32b84159fd66a7f2616f6f396d20066097b88bc",1133,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJanQvVSYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["hairstyle-f445bebee2","d42f03f8a03d837d3f8401b20af0858b1e5f2bc989d431a867ddfae4ebe96665","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYxFicmOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d","ab75a562853deae64ebfb11df73bb8dfbf4194853d4d00b34deadd67c96b57c4",1131,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5J6rMX797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["hairstyle-fc1d81d2e1","d03f32980727f4737beac3eae6ff6eaf581dd4ad5f1f45500b91c3c3b7a72e20","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnXWKRQmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","f19ab8630a2612227719ba5603543083fd2593673192c95942fdee83a925d577",1281,"hair","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc9JAMBSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["hammer","3610946ee5c7858246a4c67627e69b19786007ee6ac7f0b821af21a7a3697373","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQLOM6ImojJ0EqeDCvBrNmZaXVdY97gSpOWi","399dfc294cf329f869c0366965f7e5ac9208436ca201916246d6552d19af12ed",2285,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMILNQK8tsO4cexqW2RDgkE3zZbNXSFGitmna"],
  ["head-elderly","78bd8f5b107085245d9e4f56a79827a1ea8c2e792ed0edfa2a30cff4e0e76b81","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0DorVlgrYldRWJcD6vE10SjNsXHeA9pVMfQi","cef36d3ef7ee93bc6d660777dae66425a786e49e85216c4c88e3f7597b7d1101",1604,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJojf8eUZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["head-hard","bd97063a7a56ed6f25cb6d836cb3e982541d2bf1c74424c19a8de3cc61c00ea8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZO8Wo33aYQrBIUTu69nkMxWmS4ah0O7LVCp8","c2c662e8d00255fe702c943a2f89187e373c884acb78372bb0814e9163e84121",1609,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuMfV4aemvaQu94EYJs8HpxVzofny6iPtbgC"],
  ["head-round","be4c18056e31d3c31f3db692800d8804aebb3089d42d1ca381034cee238156d7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qq8MLJ797jl4ubX8xrRqTZasyMp2WA5eLGU","e2532fa873be59cac6c404a49a2fe5136c189b8117b01230db96cde9ecdd8090",1555,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdUEmgcP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["head-sharp","3191e77496e5db3f2b2fb45166ba250ccfc297caafa0b9827224292aad592f68","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8YJ9YOkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","17e9c903a97f458ab994ac7c16f6168f0a844654d7e47d4d7b897a4849ee1b88",1572,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz3bQVJemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["head-small","9b7cdec6cbc580cebd6534fee3b763c34ea899f6afbb19885d0a5f3ad1a509f0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJALCP8zoZUC4muiGcQNzjfEndY5y1w20B8hTW","0ff1ae83fcb3c893ff1304b4ce9fec39f9125caf1d1db0a0ddfc408cb4ad74aa",1596,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXrc34OqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["head-soft","247a6d8816cdd4cd099b72ab76e6d9d6fc51a1fba8d9721dae7ba414484d8aeb","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPNKR1LpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","a79cfbe33a5bff33985231c6fc8c4e64aff2b3e5be1c4ef6f62247e4f30b4ca0",1529,"head","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg36CT7dcU9cpECTimBdjaqbNn7vQsxGR1wLk"],
  ["headband","5e5bb14204bfb85909d84c61e72edb873b0d6022d505cf571f45b20546efb947","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJp6QyYAbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","c7cda97396f2dd76f26dd38c5fce5c79f5e04f0217cb055256e75c2cff1bb143",1522,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeAbifuyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["headband-tied","55d0e132d67a15ed31a67261cb162d28a1e4668a24a810288a5ae0a32823a1cb","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjvnUX7HE4IMO5Goa7cgLxPJ0VC6lU8vbt1A","1b7748e9daeaabc804e12a59cc615e912b6ac060893646f11bb27330d65b3d60",1499,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmkVLVaHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["headwear-033dee6b29","d3749f55501438a8832325bcfc048aa27904f77f71861d1af5a82127f3f3db60","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxbSXn5WZsq9k0Von5rUfP6OgQ2TyptCKHS4u","649d81aad735ace2c63cea047f831fd728e628836576d1315bbe9ca6b63df6cb",1576,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJh5K3BtMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["headwear-0cd17be303","27349ff5dd00d757d69a3b4c3b4a4bd9d3ad42f7e38b5a3040c3f369c3bb63a2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQqli32jhzBPya1rwfCIqOTU0cV5xgsMeo3u2","e571e093ad017e492910026ca73a97f3f627705eae2c7747956a350ed9051eba",1375,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJx0XhtTWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["headwear-1477253d20","1549257204e6c50c2e27a411665aaa7056928d5fbb3410e4ed714108db43cd19","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7gq6OoXKPBOUWGyFuM4DlL1v5HNTZhkte0z6","2b307cadef3e2d8d254d9a92c2e9e4298d8ecb1bc1c0b81b8a9cae83d50ec9e3",1483,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJv5BaeNEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["headwear-15f86f5373","708c958c62e14d1c35ac85dace8a9c3cbb8f64049b91c55b65e0639574c00347","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGapCPyRfoVrha0LP4mAS5KM7wtiZbUNXJxdC","4f0ebee976fbfd59972471320a0fcf69272195b4c73c423734875c4d38b98813",1352,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEJAcyH1LfKL5D7TAFe29bymSaPCIQ846MdzG"],
  ["headwear-1937fffde3","214b500412f2d11c049e7bdb3dd6f1841ae346cde3f8eec5554f059e8e0e6f1f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxnIRyjWZsq9k0Von5rUfP6OgQ2TyptCKHS4u","a7990409910bc041478203a4e0c4e945b6f0709750095a15f0f78389b85e9da2",1509,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3L6GR78pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["headwear-19ddfab955","3d80ca12822fedb3e4a6ae21264d115107aa897ee44b22e27c788838c98e7d5f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuhyDBtemvaQu94EYJs8HpxVzofny6iPtbgC","f63eb7f715ef313882aafea45eb35cc9d00f2d6a041ab470a208f037b9e1c141",1506,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJckw68ISnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["headwear-1a68ad54cb","a8bdb5147310c6b5720b20fb99a6bb2f1cb25c6f4654291d6e619a5b2e3fb1c0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnf8Y55mojJ0EqeDCvBrNmZaXVdY97gSpOWiA","e99033a36187c3b145ffa69eb0893acfc38f665a39f2c4b9400f83a119efac46",1311,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJU0vGbtILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["headwear-230673aac4","a83ea9557dc869d7435a4b9eb851c666a31709a806a2b850dba761e465be8954","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJytUFOKukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp","1a61dacae911897a51e5e4288ebd65f605e5efea98f79217e41f6318f24820e7",1523,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMlI3TOtsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["headwear-297e28b258","55d3299a7e4baaf88e976c0307b820f7c11e4505d244c995a5cc1702f70dac49","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1smqCH6bo95WClq4K0wxZUmJcvThgdVenO3P","b0c51ea5f23086458ba1b3ac513f6fe01d3a74ab49eec0f33024a161cdd31df6",1536,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQUkelWmojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["headwear-2be7d06bb0","ed63459a8d695743a6fd34b517df65972cfe89ef5756f8cef89d4076ef478467","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOG9gsmEVHevxIThUauQkGJEBY3D2cPqy8f5s","d2edb43dedcf21ba52f6465f69b3aba8e5df2ddcbc4be6ec3c58ef73f8c5c0b2",1530,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJm59JssHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["headwear-2f761d95ad","611c8ad5b53b0854f172e631b548575da507b774da50f821730bc85f94d8fcf8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQvOthZjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","744821052e0875ee378820c2d39610b7fe035d8e6baf8e53716ab969d490891a",1511,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCgJehs26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["headwear-39779b6e3d","fb24c698938e8f237dafed5e8c7bd0d9dc761d365081de121d6fef0acac9d562","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeHvfVlyV3OvUJQExAi0bGoIZDF74LqSnHRdp","c2bbfb5a7568ce5cad5afa652b313391738b986b83f0c45aee00fd352f8e3205",1542,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg3tnDOcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["headwear-3b1d58a6ab","c8d500c626a3b3ec82b74b3a437caf383718f0a2654d298c115b50c52ae76ed0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2uJJ46nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","d391cb3a64fbba50d74043fc32d798c5f76a39f535f24841a801ea1542c99fdb",1504,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtDON7rUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["headwear-3bcdcd5616","b78a0ce6d3b01b5a660e8ca4783f9ca391a3149e1b3b30f54e8f5941a2726ff8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlU2vONrWYxAsuC7ofQn9pM45OD0ERqkdBXJU","fa057571536b3a394004a8c3208371e036eb167edbfbe585ba85e8d2a65c7546",1527,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgk8g7mcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["headwear-3dda88db1f","dbd4a8d9dfcbd1f7b4fca707b90514b987539519695f00de9f56b5850c79eac4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMnnUL2tsO4cexqW2RDgkE3zZbNXSFGitmnar","30cde62493cbcf8aa5d78c1fcc454681ed797b005ea8052904486805ee450c0f",1555,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoylBJqZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["headwear-3f42747d0e","d8b9c74061b7b2f71b9a293a4911ac8befc58287ef7d7c08be775fc421d2ac9a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqporVAVdkOZgJQ8mGRcdx3SsWvPelyYFTt5V","0dd0e379d34ffe84e98d10db7dfe0adc8a9468cfee4e877906ed628f2bad6dbc",1555,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPD74e2pKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["headwear-43568c5d3f","fc960f601a8249e48036179cb852d673c78972bf0f641bc9da6f6f5025061c43","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlWfAF7jhzBPya1rwfCIqOTU0cV5xgsMeo3u","a25cc795c10dd760a76ffa89726e5421830aa69ca39ef61d9e75339e3282eb1c",1374,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHHmRjcQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["headwear-4dacc78bb6","e74c67a50ebd94247a1a8c83832b6224bc19ab4b0378ed6ced72f761fb548f9f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnd64OQmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","66e9294babd6b3ae7a5ebc9a0dcc082277c52948d12a733e4fc579fdd4201da9",1572,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMyIUsftsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["headwear-4dfae37a7c","d6c384b14ce2882088489c98d700fd16782e055eefc7db7adab31fde98e9b1d3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuyqdT7emvaQu94EYJs8HpxVzofny6iPtbgC","6a601fefd636984bac5acc04f488ffe701a99dda61bd75ee988ae388c3e4962c",1520,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHug847QvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["headwear-50a041ec4f","65a79adcd02a319fb9ff453669ca6f54c4e8d3dc8c894efc9d02c9b3a55371c4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg0IMOfcU9cpECTimBdjaqbNn7vQsxGR1wLk4","08b6ab026711cc4bb5df1aba84fabae21cb748eeb3bac37b61cb42e7986c4063",1553,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvfAVHuVEmSnXwslYEpV1yOeNL8gMtqhjPdf3"],
  ["headwear-54ce832f68","5e8a06bceeec4077b44c0612f498f406930615bb91b6613944483f99be125dd7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ09HEEMgrYldRWJcD6vE10SjNsXHeA9pVMfQi","ec7749b8f55101d060b437d39b1f9da6235d1ab891cb39e64313671735af98b5",1358,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrzrVcWhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["headwear-565045ed64","b01394da24e1fe1d737dbd4ac32f22dc52ed0b50b6aa70d7636b134d6fc18c18","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8lyPKJkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","8096e23976d9396ae1279075fbbf770c4a68cf0c1b504f90b316e3f33012e2c6",1504,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJum233VCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["headwear-568f3aaa2b","61f6b674fd5d7a406eb7151a4d5181c8c763875220e967fd2969ccc79307c7ab","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlsbg7KjhzBPya1rwfCIqOTU0cV5xgsMeo3u","eda6dc9e8a8b0c9f26fa97232f11bc21273b55346923c1b352bd04c4c997dbe9",1499,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAacBVZCoZUC4muiGcQNzjfEndY5y1w20B8hT"],
  ["headwear-56e8b83720","f6960e4317cebf3c2a3a91633cac37ce66cc91288f2193ac4c12314a6f5de703","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn0G6BimojJ0EqeDCvBrNmZaXVdY97gSpOWiA","c415e968443e6835e1a6a2930ae267bbf44a20b1e3544e41ca0f4906d4cccf25",1374,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUvxykaILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["headwear-5b4d4fe1ba","0c614c1e78b355b7bbcc8a1a3cdfcec91ad24a882c0190fae453bfd971b45364","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmjVUBS26OYrIJuNP1pvSyz29edFtKbngjRc","4be2e3b4d303e6e0b8a7b6ee54eea57b693e5dd1d507050056c2234cea1058a9",1497,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAUlQtuoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["headwear-5c7f7cc8ec","6ee54f1a0e71886d9a72afd2b42ea89b17d3304b97fbe00ce45974ed92d4fc6f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPFLTxMqIOpAoLKbZ4nW9Rsil2V67yuFwQhq","0eaed712e984e4bfd88d3f69851ea924e0769d7d1cbcfc45e041053b58660cae",1546,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH5JBWGQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["headwear-5eefabeac6","e6296113461c1aecc9474a8c4217a4703cd71de59a57c12b08991fbda3626f78","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrtwPW5WhuJPmdY8zI2ptZXAoEj1c6BMKvrQO","4033c5589bdbdbe5773afe350c9abea3af2fe3e25d4e92d387d25f70ca3c33fd",1522,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJybjCOaukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["headwear-602815cb72","6a866cb5562e8ec670d9a6be1f0f25564ab81e5901419658c2ae3542f0da57ad","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaQB7fuYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk","fe19efd79cc92ab67dd0932263513490347bedae70fed5a2c414fc672357907b",1507,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDuAnJXzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["headwear-67c0b038be","0f2608216cca074a3204438ed3d1235079cfa64ca86caef227d301118507b141","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmrA7wB26OYrIJuNP1pvSyz29edFtKbngjRc","fc03192dcf77932cf8bfee68d4e8468d090d5cc212b4e15500ca2b73a88e3fc2",1506,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPV8o9lqIOpAoLKbZ4nW9Rsil2V67yuFwQhq"],
  ["headwear-6c6450e55f","1b0ee1a21ff3b4ee05e1ad6a5606e795bb5ce546bedd1d8611ec16bb1b8b2004","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPkiHXZpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","0c5f0d4051d72c005a8890012dd7ba24e6f0ff10f7e5b61ac80f43e1a6768e5b",1510,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrSzpf6huJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["headwear-6c7ff7217b","f8b7b6c97a5b368ca769afd4140372ef076c613c6b1d6c253adba1f24cfc2e5b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HvJylmnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b","93534a71816f86f357be981e32b477243ef6e3517ac99f3d4f4cae885d8a784a",1549,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJX15VHVqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["headwear-6e4e7562c9","dc1153e0f93ddb4b838fa9c0f8822cd29f017ed848686809075426a39f7fa76b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCFSTnW26OYrIJuNP1pvSyz29edFtKbngjRcA","d0812812f5cfe1493fed6a9918662bacf0fc2f5ff6218e26f404b3e4f9cdfc86",1569,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdbRA5i3P62PI3ciLaYzgVX8FopBADxSrGmvQ"],
  ["headwear-6f101bada9","37e3955beb77fe4b7da761d7b980d42b24d15ebcd3159835267a6069a4a7013e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuNVKXBCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","e4d7023486fd2c6e067fda468fad4c28f8ac967ad118172fbc8b941a194e481f",1380,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWM9DfXvszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["headwear-71a0d74ebd","a086240fe7c592743c779d441d74f68b0640964929eac19bb229eeda8531b1d3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlrTvuejhzBPya1rwfCIqOTU0cV5xgsMeo3u","41204a8f2c92d90b385cdaac60fb11819f7b836df24ec1ebd2dc46e6b1d32a18",1544,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbva6L4AtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["headwear-7db5df447e","a619b10127a02bd363867cde33916af40786fcbaf884d135160c0a73b64c7162","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJphvFaSbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","93f52780aa19331eb26cb32eba8e35b4c77c002a49b0a2763685d1743ce2952f",1495,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzxM0XFemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["headwear-83b873df5a","7a2cd921020ba7cb4893d17f936c1e13f4597e45c793f26e619afd623d23580d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJR7HJVB0udmODoNtpa0FMcwI4k2Eq7nJhyvjl","f3c634c923942d596c6e2f7fe81a92a54b7c55fad5fed04a12ed4c0c6f07dbb7",1585,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpRGRHHbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["headwear-85d99e4047","2add217a2279b590af76cedf47bd5ad07a2c943718f802902a92f0025a684187","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCY8wrX26OYrIJuNP1pvSyz29edFtKbngjRcA","0b3c5b3dfe62c2052b3cbf5f891cc4b76db0747e1b4a8601d13c38e72e5ccf33",1497,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1LzJo06bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["headwear-8de2f47e70","4afbbc19551490eade60c41d3e9712293e23842ade524914f87c68fdd2043539","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYFD0CxEOMAlNnPZ41ev6fCGcFK3hmjX9I8W7","3b7a55f85dbd459786141aa4b70308c603311ea384ff3c9869595cde386bbf54",1527,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnJdEC2mojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["headwear-8f5c216aa9","719c6ed09512aa659b06a9b8403d1e89a3fd731929a7922dc1665f87b58b52f4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHqlIa4QvYURJhgs76VZtf9wxpMa13Cq0iOnr","ebb008aac007ee3ddf31ba61d3fbb7d811d0dc3aa8946da28d2e487b023770fb",1518,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQbJdPcjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["headwear-93480a0dd3","65a951f5e7cafe7802713718cafae6522655b8b85c9da14057a6056e33f079db","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQEl364mojJ0EqeDCvBrNmZaXVdY97gSpOWi","0a62690ad588c08d6426d36f88740c676bef6c5ecb11160d632e92429bc1c6a0",1505,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhEnDalMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["headwear-97f223f1f8","1b55583ebd64421c0a9b30fbfa08e7dd5c579bfb93b3ba1ebbd54c9c72430826","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJndcdz9mojJ0EqeDCvBrNmZaXVdY97gSpOWiA","7ddcdbea22f27933d7ff94d2afabaddc5f4a81e96174ee6e3075a8eac4108f1d",1505,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1ZiNIX6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["headwear-a028cb812c","2e28d29dedae622849c4190baa187a3d8faeaa07f19c2d5be5247939f6eec2c1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoY3mA5uZ9MPZpHJ7VliuEWDfATdxhv62SXnm","c8690341c788d205d28def2e27a70224b09bed0cb443b04f9a36c552e8038b08",1506,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQrPMUsjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["headwear-b15ef7a656","1998b77dbd9b9278c1cb06382b175c54a57b7664237b8f3755ed9c50348a3e4b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJldp2iZrWYxAsuC7ofQn9pM45OD0ERqkdBXJU","6854fa7db30c536c279d1b06ae815308c8fbdfb3cb07d0910186180df73b5fb8",1538,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZmiAkGaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["headwear-bb1602bcf7","3f7c216eb39717a7515c8b0b0b01149ebbb1d84a9b5cca64f6a60b4fc83cd29c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJY7Z1tFOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d","4c09cebdfbcfeb2e4fbf6062296c19af041dce78954d618514c2e12621416b3f",1516,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6BQcAKDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["headwear-be9bd2dd30","c44b3130805859f97bec65790a91ebb8716a680d85b47039aba7eaa59565b9af","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRc8p57F0udmODoNtpa0FMcwI4k2Eq7nJhyvj","29ef9830048a676a19777f5ab2b33d3e43419e9c249c49265436394689ca20cd",1514,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuPOF2hCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["headwear-c76eb4389d","d369ed6edc31368db646a0395043383cf72bc7887b52e57ff73f5b044404c8e0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2PeIFGnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","3aebb9b7ddc541abc6e9da855e94f0c2f7f839597dfecb6be0852dffaa0ccccd",1563,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzdKlnRemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["headwear-d07ee58483","eea6d1b9eb72ed6f394d419facc23328bff44422aae04e86ab7199fd6286e591","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjQ9ZkTHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A","9e1e42e56fc5834b4185d6932001470a86a9014a36ec92b650ff8d07f436dcf0",1503,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjMmtnVHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["headwear-d22e5703f2","80519da60dd557c4888fd2e20693657fccf99139153c87789d87a5bf214e4958","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZfkjf9aYQrBIUTu69nkMxWmS4ah0O7LVCp8b","5fe1515f490efc6062a8296efc5ddfdeab7d1b75e746aabddac2e56b8746e11f",1351,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrvwe7ohuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["headwear-d3438d9dac","0e4e8626be7db454c4ec8ff835e35976478443523c1107720aae4e9da8daac04","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuiiTb4CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","5a56eb0f817c5da3d5c1ae5d5adfe5716942b0ef778fd57b2544c3e671c1f097",1545,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWD8ul5vszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["headwear-da380306b1","56e0bc1323c4e3be6e2c93c11a92b86c83e7f42a9e15fc556d40d0f58cbd1126","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJP5O0F8pKeUGyX2kj6u45AOQiSa1zYH0mqZoc","c5120a730b55baaebc9cf1708eb0e1d03c725b3eb8da3876cc7d0a8cfabb9e69",1555,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyPwdO7ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["headwear-dd943cf2ae","488982e5be741d4268070fcc16e9543961c60355aa0a72c88b6e08e422ab6826","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAbdbyfoZUC4muiGcQNzjfEndY5y1w20B8hTW","578d91c45edde8884e7741a39a9e2e6f088e1c1d6a4d485f7ed644d41218b788",1492,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc8esOxcSnxBpQqGNDcTHbLmYz8uXAl3oa54t"],
  ["headwear-eb65865e8b","587c0c58004bbf3f0aa0814e4eab1dc3a8400ace3093b441664b57090f7a46d8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEo0PknLfKL5D7TAFe29bymSaPCIQ846MdzGg","7bdde2d5eb68306a8fbcf8527a6ad72f581c3914b5b1d90b1961df8a99629200",1529,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJY9eSSJOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["headwear-edcc4c8f68","0dec51a791a75daa952c69d5ce0b3565976e4eef8702f3862bba15f2f4b99501","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZRT5H7aYQrBIUTu69nkMxWmS4ah0O7LVCp8b","d82867899b72f3f236a9d3003352a0d453e1ca1842f59ece2b7d5ac19c07417d",1563,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJx9z0ELWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["headwear-ee61e12ea9","67dd115aa1f60c3273708b788c8e93bbb276e2c66ea5c652bb54a4ca470c5891","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ84VGiikkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","4a1e99e996f626f179ccde3b756de3061e4e089a497bf88fd9fb97a277f526e3",1507,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHvzrEtQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["headwear-f0792966be","02c4359f5163c15c42d01935fa3a0e3c3e4cea9bffdf1670b6b740fa217c6caf","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYBNblJOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d","b16b166b4e8d2404a634fc109fed79911b4be07fff4ccd77691844bd0ac62c86",1523,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWpHHTEvszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["headwear-f20e19a8dd","2ac5c206070ea10f0c940e6b37e16199831900a9dbfdb9990a76fbc58f1878ba","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCCHMuT26OYrIJuNP1pvSyz29edFtKbngjRcA","19d4b80c81c4e964587c5e0afd181465dc1d55e15383bf28c67dd57f8c7b6f70",1361,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuQqQmNemvaQu94EYJs8HpxVzofny6iPtbgC"],
  ["headwear-f431d3a299","6eae67a5f4ffd6837a91dc57d7b0d009fb5defa27bcc20581663f6e47f28df60","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwlp3azT2j854CWbaITZyegfXimvd7s16cO0h","ece84805bfbf6b5cf2dad7ead8ce06393b703c0fd4de981bf8921dfc28738bbc",1558,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2tU3ppnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["helmet","1de651d81bc2dee6cd44ced5992e930ee2fb84f811e111b6cb20ca426c229e87","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe8HUsuyV3OvUJQExAi0bGoIZDF74LqSnHRdp","1b682732706d4007cd3cd19d35ba288a07f2412bdf643e032320a41460ceec18",1497,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUEwiEgMfUBdnwAX5LTajlNc4mrgzi0RJtqp"],
  ["helmet-horned","f0f01133429075a77892ae3c58adb90c73a021f1abfd42a09ca0ea566366be1b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGT0EpQRfoVrha0LP4mAS5KM7wtiZbUNXJxdC","c4b01edca49d7ecfcb5a2b8b698556faa264b5d346d09e6755fff5d559327dd5",1526,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8yvCV4kkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["hip-detail-0609b687dd","172e41d2f470fc7fe5afa07d9c8957eb64999810e90f0fcff2ee125c8ddc9055","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJt6gDM7UYJDfpFXWm3nrcPluEtIZqyLkaSV1j","40e48545236ff1090f3d1438a33ccd47615a641e5e67df36b302a2146685eb34",1516,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpnaUs7bKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["hip-detail-09ffff5311","ee8eb7c6162973b9eb28a71ad23b4ec55fb8d1b951d366c444c65ea09a827bd5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJowA3knZ9MPZpHJ7VliuEWDfATdxhv62SXnm4","e02a2ab3e591e32b22a31564be7e3a2cd2b4276d4a46973dbce6030118e6b57a",1368,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjrsnKir4XzPI8f1v96qBot0Q3wsUp2nxu7SM"],
  ["hip-detail-12869c6384","e31de56bc48be7bfde99b50b073dfecb18252ae5462a9ed8be6c26fabe54fedd","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhcTHk4MfUBdnwAX5LTajlNc4mrgzi0RJtqpM","4e7fd06bd14846c531fca94bf36a0ff655bbfd7b902de071ed3142e3d3e2fb4e",1341,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJASKth2oZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["hip-detail-1ccebb63df","a920ee76dcabc75f331449ebc2f448d5368fa233e41a8570333d15b92775baa6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJX6gTJXqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv","442341e86193311a1087d71755af269f98b844942f73bd2ebfbb1b5988b64931",1502,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzSPSWIemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["hip-detail-1e427c2fcc","a709a037c6a9637082bc8f9eeb3f0d9ba516746c76362a1d693c5c789f6d7b82","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe3C2pLyV3OvUJQExAi0bGoIZDF74LqSnHRdp","251bbf1666b45aab3ec1ba9a42eecbce1e62c2afbe1afa8309f46bd4728a64d5",1493,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJenIggxyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["hip-detail-1ff3150f75","3a021a396865564038c8b5211cde80fa5fc980f7c57cbd8fe703449b29afadce","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqpYm9ICdkOZgJQ8mGRcdx3SsWvPelyYFTt5V","86ada28ea99852da93e632a8cb6936b04cf95d4098f38d9e554c8ad2c31a2a2d",1375,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTc2M415IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["hip-detail-23416a3912","ffc0481f4a3feb9206f32f52334046bf02af434c62cc85d2e8770cbe02621561","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVRkbb3UF2veAXohUuE59nTQHRJIYjtiG18aF","ac84b906fe3c9980577fc235bc1a0b5687d1d45842d726e59cf24ce8293c1659",1536,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCQoV9gyV3OvUJQExAi0bGoIZDF74LqSnHRd"],
  ["hip-detail-24d842265a","52527b5d2e2870eb89f834b7af56f442215ecdd5a3e7d87765a71de84f05c7ed","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4Grk3LlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3","2bd949a301141789128aef1c028cbaa7ed1529f1c1d09a1860bb08d9760aa8eb",1540,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HlBrclnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b"],
  ["hip-detail-2f6270b22e","6350183ef468c3978754be45de92d2d496229d21f2325e3d4ff412a643d8fc0f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtlBwDZUYJDfpFXWm3nrcPluEtIZqyLkaSV1j","aaaf150e38d8042734a8b09f75f7c539a4954157a0cc8f5c72ef6dbd675aaa8b",1538,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlPL9KjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["hip-detail-350d811882","d906bdebf4c6bb59f41dd802836ec4bd390cfb884cd07fe2bf3ef8c5530e8112","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzzXDLsemvaQu94EYJs8HpxVzofny6iPtbgCZ","3e6c8c3dd900a320215c7b0466b2f4072ec4960c456d23e0c6a7b5906d790be5",1324,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJet9DgPyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["hip-detail-4ef9d61931","600760ded8b8b667932aa925154b87e39cc075cd1332ca05a87d393d563f8481","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0z9QvXG2iOewJtjGzvNcmEX3TBnoSfMDZPH","13b794ecdffdaaf9cea998e96697ecf455f2c4a034cf5c7646d1acdcfb7b162c",1530,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCUpPqsyV3OvUJQExAi0bGoIZDF74LqSnHRd"],
  ["hip-detail-4f04948e2d","1724ca1f90e6fa52dd4b9d9fffc288524df43e73ec2a49792f2f9cfb0a5b2c56","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvffs7LpEmSnXwslYEpV1yOeNL8gMtqhjPdf3","e1836af63c06c4c3495b5be0cdd704ce417042d72f78e6648fde0176d308b42a",1530,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzbdAXEemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["hip-detail-5028514dfc","9564c2e892a5ee74fe971d6a7d863ce97e4afbc6c51758acfdf486d84c51c92f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyrmCGqukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp","8ed17dfe7cc4130986f9c7f3b5eeea02030f3bdee13de2887ac26118dd08cc73",1523,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnu8i42mojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["hip-detail-529875e9a3","3a86f2c0009f9bcfda21465f283b4d60f5b53f93b311835a90e12c562171f4e7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdcHH4JP62PI3ciLaYzgVX8FopBADxSrGmvQl","6ae98f75b31d459add941e05561c45febcae65ee1da4923a7d61615111e22459",1358,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEDdrUILfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["hip-detail-58e9ee4d3f","204da70215154e772e0d0c460421ff793de948320ce6be4aa4c990a72f4580c8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPPWmJFpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","cf84e9eba7b09d1b8c783f0dc46381ecc39600f4aa3a6bec5510d70803bdb604",1540,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuD4esECyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["hip-detail-5f1def5282","9dee63d6f8a9a2f5a9fe7255076127e6eb85d460a40fe8840d5630d2bdb9c7a5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJph7zILbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","8c0649fe83ed2dd459cfcb0449ada1355f722c20b5192f7c850c6aea9d85bee9",1519,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpioBjMbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["hip-detail-63172d6fcc","7321367a96af6687d5d998dd3759c75b98422522c5ca5f4106147c778c60438a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcCZgYISnxBpQqGNDcTHbLmYz8uXAl3oa54ti","3c3a63d006ed8eb4e597df054ab579375dde5af5d31daa8771c644744176f075",1516,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn8CjIXmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["hip-detail-71286d9bab","7c953867f2327875fa7e9a43c5fa07af81fc368cc089146fd1b98c4f09c834b6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8wwcrpkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","dc05fb67a6b4f2f57609c659a452b6e9125fc834750c6789186079e8cf6eeda0",1317,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAEsbtVoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["hip-detail-80424c1769","c6c5205d3565560a373edb3f25c46ada38023b7455343230673ebe3b67530d7d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpIrqg6bKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","85b25af9367262b121db0ea9e126f2e6b23ae39fd92e34030865888a123c8016",1514,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJO3kwfYVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["hip-detail-808f462db0","3d9f2004485780c5bc3f07ba95084524e85d9400bcc1720ccc343b8e4585af58","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtDjDprUYJDfpFXWm3nrcPluEtIZqyLkaSV1j","cc189562d32771a151a84857f88c3c957c7661502395a57adad28041141e4668",1498,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbC1pLnAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["hip-detail-816c5c30cb","375dcab0f5274b4574b2007d3219d32a90add2e64e91dc1caa11261dfdc0af97","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIljUhxfOewksxBoS1HQCihpL7c42Ky9uUFvl","06924fa875ac72f9068a0c4928c51d0601491e0701698831b6aec67fad68e91a",1544,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQ4qwnXmojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["hip-detail-84287b2a53","0d9a0a9e22527a31c93f39fb56529e734e59fdc257cd274ee9c145ef149835c2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnIqnefmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","6ea02ecea570a7fe15c74d140705aa8355961176af290b204a5f9fe9a0cb892e",1540,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIkIglyxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["hip-detail-a0bf6066d9","c5fda440d198e32648c62e7300ec5796cc1a00d34d95897a6b6ab2d7350a5fa8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmw7xriHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","f28934a95863e3baaa95ce6fac44e1d6a6850c11ac9e7df72facaea47fab10cc",1496,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJm0vYATHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["hip-detail-a769d656be","81c17a69e4f3465038a7c1d765409d14c9c8aa58edde7b82f554239826171718","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVxToleF2veAXohUuE59nTQHRJIYjtiG18aF4","48ad23f3d331fc0355f6ecf756a1148b76c907aeec0bdc60c00ceb6df772f36e",1321,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMEczxCrWYxAsuC7ofQn9pM45OD0ERqkdBXJ"],
  ["hip-detail-b47b97d64e","d35e69d92d17f01994e1993cb83684e5f291ca5bd648d50533e197d300c0e6bf","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQE5461jhzBPya1rwfCIqOTU0cV5xgsMeo3u2","6551c53d65e3d4639c81478b5d1607313c637206649a8ab5c2245aedf16fb253",1519,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtP6IPnUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["hip-detail-bcfb2fe28c","e4eabde7c86ac54c779fa6ca54c6231bf864fe12a8dfc6282bda9395a9b64cbc","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbaOO3bAtYUndMi56GkX19q0A4PzyeIloBrEa","b4d67e57093ca8abe95e7284a3116e9563f7dde1207cd893c0693654821f446f",1326,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuPrhe4CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["hip-detail-bf83c86e42","1f7fcde1ac3ccebdac8e8cc4b5b51888dc76db7100bcef7bf0d3ad276f3dd439","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgAo7CDcU9cpECTimBdjaqbNn7vQsxGR1wLk4","f766d2478cdb89babe407a4cddb2b66ed57351b3d9af15f84a7d903336a3cdd5",1347,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVgaVuTF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["hip-detail-caf810194c","608ab3c6df78f3f1292b053a0e8fad34e21398c750e71a0249f4fe2ab5ca0e06","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCxuSeuyV3OvUJQExAi0bGoIZDF74LqSnHRd","24ed9fb097d7158f3d6bb2c35bd82e31ca6dd92bfc58898a9ec1227e5bf243c0",1497,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQS9BsPjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["hip-detail-e35f0da919","7aa86634799fa9c328ffc32b840eff1672aef646a296b4fe40fdb1e8b7b7a939","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJId3NfwxfOewksxBoS1HQCihpL7c42Ky9uUFv","07acdde5c2b3d9634a7c1439478b92d65f527c95189aeec75c80f3a82960c2c9",1527,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7K7PrLXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["hip-detail-e41f9644d1","44288dcbb14cc9c5dd2cf81006af35d70245d2a88b63fbe43e87dbfa11e6f980","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDKdEJWzEwoh0WXMnscL279N8ayVQUCbRzS3p","86bd62fdff5ef1cd200bdcc85ee29a6f1cf88ba7c22302b3ff1cd167997cee1d",1496,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwx1iB9T2j854CWbaITZyegfXimvd7s16cO0h"],
  ["hip-detail-fef2bf16ed","1aa694ee32a9f7918312b4ee609fbf4deab632d2e6356145414d93788df738e8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhZKEzaMfUBdnwAX5LTajlNc4mrgzi0RJtqpM","a137f1ac67c2d07a6ae08347fb0b15e32a0ab5a0a2db061d2715c40b8f1fde87",1525,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuGtjENCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["hip-guards-097c036f92","ea33585bba4a2c9be4dab0256ff5ca70f907fe173d46dedf3aa9859aa30d8aac","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmreebkHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","7bb39295b23b39e1efd4f54d7defcbd7fea4fc98d0cf6298704de2652ab7f120",1565,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1MiRyL6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["hip-guards-0a31b534fa","ae970927e6a6ed255e6c7aa35972fbecc44116bcb464003f96044cb36b4e5354","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJY2ilmdOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d","7ec635c9dfd2b561197a488c7fe420b50636ec508f3b05658905ddb364bfc120",1569,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZTEquqaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["hip-guards-0dcd4ce372","eacff68d1c1c2a7e9e8db4dbeca535dba877e1af07094c229965ef2c80ce49f0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8sgpBBkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","d524db8ada784c1743a76ff54560a19c9aa836c635a1c8b0979038fc9a2f1078",1396,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDynAGamzEwoh0WXMnscL279N8ayVQUCbRzS3"],
  ["hip-guards-0e413c7335","986679f0d31518d1d21248ed5c4467d50e31baacb28345b621d0f30ce465b693","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2c8si9nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","ff40aedb5c02b5c067468168808f4044341eb5df1089d0af8e5e0df7750f5584",1569,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5VxDzX797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["hip-guards-236e99f0dd","dab931eb4de0908aec6a8e597ce001ec061264c9ed0e4175587cb94c6e37c961","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDyu4KfMzEwoh0WXMnscL279N8ayVQUCbRzS3","bf44929d27b48d14c085a65fdff3b5f16eedb448eea84e4877d12343751936c7",1504,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHJ1RrHQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["hip-guards-27f2566350","c27b835d52fbc8a0411bd6274de0dfed44f34ed847bd00bf3ff6593b06d2d42e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7YIOIvXKPBOUWGyFuM4DlL1v5HNTZhkte0z6","9f277cf5c0d7ca73e293d98b50bd935b227045fd8ac798fa8e3f9e81f7e0f600",1519,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOjsQSYVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["hip-guards-2f285db623","c54c79a40add65064e2c71baa2e57beca17af70b9d817cf91158aea920d70e37","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe77QLvyV3OvUJQExAi0bGoIZDF74LqSnHRdp","4ad3f05ae787ccfc74f3dec7257281a9a87e5df4b3999dd72884e43fe0100b72",1549,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2JuxEdnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["hip-guards-3bf91d59d2","734ecfaa08d645df564ba5f59a99731d5ce8d44a79cf02917fe885b13f27b34d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjrWQR6u4XzPI8f1v96qBot0Q3wsUp2nxu7SM","f23dcae54ee4dc5c52fd18457dae9a6111d65dd8e0942239d8b590e9cca9b37a",1544,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwRP0cbT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["hip-guards-3ccd3fe501","90d7fabc1c4aaf605feb6421490230bec7f3e9b08ffdb3caa984e53397952b51","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQLnUPujhzBPya1rwfCIqOTU0cV5xgsMeo3u2","f01b00772a009792a478941877490a7971912c9a937e67905a9c0a8e1db7f1a4",1546,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHzRmWQvYURJhgs76VZtf9wxpMa13Cq0iOnrA"],
  ["hip-guards-49fa3ddf41","80eb698443c2167168bbb5d7eea7618a9d904b5f90a7cf87c9c4028b42b9e2a0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCVDtPyV3OvUJQExAi0bGoIZDF74LqSnHRdp","00b878e56e49878a3604ef215f17c3b5cde57f90be7499523e723e4d4af131d9",1543,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOdNC4VHevxIThUauQkGJEBY3D2cPqy8f5spz"],
  ["hip-guards-4adcc3ed21","cfa6ccfb5023f7c70279f3cc0ca9b765dddcbeed2826e1b7b28b796c03ad5625","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcCLBD4SnxBpQqGNDcTHbLmYz8uXAl3oa54ti","a3b5ff6539b9b06e1a285cb3250e34d152b9b8cb19212ce75fdd20a4d41bd0dd",1511,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0VivzfgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["hip-guards-506eca69db","e9f81f4880058e619a01bb1e1c72053cf0f133eedbe404a483961bbc053c398c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPofCGQpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","66a21e104aaa742baad8b33a604d3db3258326e833e71217c7c7289d20c2dfca",1568,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzk2HzHemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["hip-guards-5119934de6","154bd2b96bc57915b177ffcc371c5131f7a1841d8dfa1f4768c67d90aadd90c5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJO2S65yVHevxIThUauQkGJEBY3D2cPqy8f5sp","bdc87d3f7545abd42d897655998e34f43114e2f3520245df9dad1b7ed939910f",1370,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qbA10g797jl4ubX8xrRqTZasyMp2WA5eLGU"],
  ["hip-guards-5694dde8d3","66e71026495f585bfe8bd66d483e5221ac73e1bb0745af426396caf39ed5c66f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMIwhuaftsO4cexqW2RDgkE3zZbNXSFGitmna","8955b66b019573660760b7af04e62999dfa645263806e2db6cba5c74659565c1",1569,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHY5ST9QvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["hip-guards-5721d050d0","e8ba42dd2e6da13f5b7db4150797ac20d17e66a76d4d628a6488b3f961912ebb","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2h8cZNukVH2MI5Lo4ehEfAXvZdcmtWqPg7r","ae79809970ebacba7c28783c1f6f1fa2edbe5dd8a4704563ea2abf8b4c3baffb",1350,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJel6xmYyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["hip-guards-632c1d8d6f","5f5e84fa94191b7830e3166fd25630f8ec9c3dba1d0997dfc29bceb2476fda75","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8Bz5F83kkp45TvAnoIBa0rtCf1lbyXYjVKQ2","90d4f92a875bd7549f75b3a471682b3c2fcfdc2ec4a1efd54ac4dbe21a48d182",1527,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJas8bjJYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["hip-guards-7705646b01","3d1256cf87a784e95b90dc3bc6f5eb5b5fb932adb5c8f4f19784c7e1ee2caf1c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqppfiQGdkOZgJQ8mGRcdx3SsWvPelyYFTt5V","47cecf635cd1f48290b23594735dded455f441f5c87e8e66dada349d57849df9",1543,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ39Hga7i8pYHJX5rdkUTfOKtvu2eGIELmSWqB"],
  ["hip-guards-7c2fb790fd","80b3729d5721cee029643ce4660eadf165ba214b03ca7956cc90a94010faaa24","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJv6G7K9EmSnXwslYEpV1yOeNL8gMtqhjPdf36","460b7406efe357ebaac93c0a6de65c64d65a9f6f93b54ae7d47862378b357041",1551,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJonmoiOZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["hip-guards-81b0d2b07f","7d3a5d4f9ab7b8ae1f4976cd0889726cd9d50e9dc3fc4bee1d86243a1af6c2b2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HvCjdDnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b","6669e2b95141e9ec371a25211a798a04d2b29c22e97408cf6b4932ff0bfa5ff3",1521,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjPwEiD4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["hip-guards-8dee63e31d","d3c2fa270dc910cc5df19c0eeaee500e2651f342cba3c37bca4fb023f16932b4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZkIskuaYQrBIUTu69nkMxWmS4ah0O7LVCp8b","43881d76e48ce342f51b853b11cc4ce21bc6ccc19b14dfae4d4bca1bde6234a3",1573,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUSCbRMILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["hip-guards-9229694e23","7073b17b2a4f6a6161a4fea66b1346252273cbd61f9b0055dcd096488f8a16a6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmsU366HE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","b253d2b0f57ff1af34ef49b58916e52078c808e2c9f1137534fc8ec3269c3ce2",1539,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpUANDabKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["hip-guards-98667eb6e3","2cde94494257a314cbfe5e3d1544f30dfc2b68d368f237fc332ff9b574e8535d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qoPjaJ797jl4ubX8xrRqTZasyMp2WA5eLGU","9101a674ea996fe3d92d83176fed2c92921ea6e7e3b81731984297dff22dbc0f",1322,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn2NtOymojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["hip-guards-adec966cfe","7e22e102dd92ea239379be6387a3394479ccb88373bf8c11c21f94f72060c743","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuYAQ4CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8bI","51895306c78792448f9a1cae379075b0481f2a640d0fc11f24e75a5f0fc998f5",1510,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJes42nsyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["hip-guards-b0cc0d6e4b","556532adb7143a044c6951c25e7b609b027dd15490e426545acee01be2de9ed4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy7AY68ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp","0703f6acb0fa9a1d912a6b6a5628d48b3b6301be216c5c11e90d62f4b4ba6445",1566,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg0vCmecU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["hip-guards-b70a9980a8","8390f1518dd209b411ed7c1950ffe1e3f835955c3a654bbd6137be6a2ba6d606","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2Hjwg9InMXlcRpYmJ5do0zKw4Qx6PVEtBa9b","e6c2f7cdf34d1c69100da9caa6c1f1d9e3af6ba5bfa870fefb31a7d76d7b7f4b",1541,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3j3yK58pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["hip-guards-b8e15dfdf6","579e76d9a9a7e1a9850a8f33a151d45f8750d36aab16738a451ccd271c98a38e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ37wvPn8pYHJX5rdkUTfOKtvu2eGIELmSWqBx","3f6a194957b6c2cd1dd74c8f6b30fabc4b83085b64db6ebb4977e5653b1ecd67",1366,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZ1614saYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["hip-guards-bb04c93f6c","f59f02091c45e28586dc3911a8afb3cc4a73130fe5dc488c57ea569c70872e14","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAaRicD3oZUC4muiGcQNzjfEndY5y1w20B8hT","52826aaf32b883547cfeeb9056c8e14573f4c00265cbdcc2a0f3b6476c110b9b",1531,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXjKuTDqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["hip-guards-bcd3dfd8de","e74ee873dc7b5ab9024ec4f7adb3a8e5401d2b6cea545889538e3a598c2de77c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJC3sPSE26OYrIJuNP1pvSyz29edFtKbngjRcA","49a6f829f0f7ba56072007cf83c550f8a79b0ef6c1d62dde6202c3880b171efa",1540,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjjuOk24XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["hip-guards-bce9f3f465","073c3ecebad128b76adf63157ebee924f5c6997ab6417a659572aef431e75591","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGJeD8nRfoVrha0LP4mAS5KM7wtiZbUNXJxdC","c9d0aab1135a0fc249706cf3055a96c12026c1fd0ca109766beee41dca46fd44",1361,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz8t8nmemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["hip-guards-bec65e506c","af3007a3c370898c2fa580a3536da6f63a3bc23104c772f835be1babfcf00e69","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1dsUxg6bo95WClq4K0wxZUmJcvThgdVenO3P","8dbecfff1708b93337f785308a45a16e7b3e320594c7066153db44b3dcb157e2",1411,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1zeOESm6bo95WClq4K0wxZUmJcvThgdVenO3"],
  ["hip-guards-c6c6d63e30","9ee9ee5a8b8ee2b5f6bd2ae4f438eede2acff17a7bd7892e89bebf79268fc503","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnWwYavmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","ae01b650134c74613460eeae53b29468e7394823730a97b833a8b938cce83f18",1571,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJo9wdhZ9MPZpHJ7VliuEWDfATdxhv62SXnm4B"],
  ["hip-guards-c7a089bf77","2916347164bd8d120da8c58045d6fa60bd95e666e7b8027f0dc65ede0ba31ca3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ75QSBkXKPBOUWGyFuM4DlL1v5HNTZhkte0z6","5cdd4059c466a09f5242e56a6a02501ceb3ea76e5e3827138a8075cabf3e17d9",1541,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5yL6d8797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["hip-guards-d90dec3d14","db696dbb7a01bf167db06d71ba4ea2a391dd175b9e1b9bcf08042ac2cddb3f1e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw7aesXMT2j854CWbaITZyegfXimvd7s16cO0","6d7b4b7548eb50b07b6b599bb2e6141d83825f25bffae24f97aa966e0777a205",1568,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJW203JVvszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["hip-guards-da71beb3d5","8e08892cec058b0f4940f115c019d91804bccba41eb238a9e39d4450b45d2c5c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZWW8iFaYQrBIUTu69nkMxWmS4ah0O7LVCp8b","cf0343f5574526b00560f2d80f294cff11b3ef1d9d274ea9fc5ca04e034361a2",1542,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJERPAcoLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["hip-guards-e28700a495","dcd2e5414cc1223cd8bea0f32302b270dc94556204325a46104e84198e830081","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJj3wywC4XzPI8f1v96qBot0Q3wsUp2nxu7SMb","634b8c72b2abe8cab4d7b4d9f6a914ade535f035eba58514672ea5ca67b54b22",1570,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJE5CmviLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["hip-guards-e34febae07","985060ed1bc96b96dac8a8e8ba8525dba72ceeea7fb13b2375e7898cdbdba4b2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmIAocC26OYrIJuNP1pvSyz29edFtKbngjRc","4d0b57cdfcaf1bec9fbc1d96de4f353b1adaf5f247621b233d83c71998a6dd71",1562,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEsEpn2LfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["hip-guards-e71a226074","5e18f30f33370fba20061777176a867a02f2a0557f2d9c791ad65f1fede3b7df","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjunYhp4XzPI8f1v96qBot0Q3wsUp2nxu7SMb","dbe03ad7d2d81f1d1f856701dd46908970d331cba6fce88b6d5f7c8518325b4b",1390,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7Y0vHuXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["hip-guards-ed163e454b","d1a1c8aa0f9d198b10db94652f8bd0d604f11e4ec2531fe2d7a3dbde4f120369","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCaa3Fs26OYrIJuNP1pvSyz29edFtKbngjRcA","82cd050430d5668119aa8db19ac126033cb69ea9383500c88c538a6f2de44573",1541,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvY38pPEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["hip-guards-f5b05d3643","11d35a7aefb9bd0f3bbcdd64c0eca9ebe71b2222f9ad5847d181fb12bd5949b0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXJ8VVMqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv","c99ddc570aedcee992fd774362df0c24571041f2dcf6a9c29790bc195c8ca4c1",1519,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSuj8Mh3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["hip-guards-f9bf268801","7141490a6646196fef3da9b849079b7df4d1d72e5ab65f15cde5a6adb01b5449","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjrr2lQ34XzPI8f1v96qBot0Q3wsUp2nxu7SM","0e2e5539ef1b3ba424a1f005c90e42d9c537d6de7c8796dc8805ddda2adb27c7",1372,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRtoSBN0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["hip-guards-fca9816f92","bddb17cc9db994ef7331ca16f1bf15a66f2263675295d867b8bc7c0e5cfc4d8c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSVgj0N3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","81629c871b518aada861de06945cdfc90e2f01917c485a13fd83a567afa9f67b",1561,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu5VmmUCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["hood","68a2c6ed0e4894a3bf5e468892c2fe114786e77e1b895f393904aaf120d08bb0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPCSOKOpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","5cc26024f18b8c1fd5aa21090f293a201e918e25ae7bf7a840f9a92b7d96e4b8",1346,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbH0CS8AtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["hood-horned","3edc83c5bfd97f90ffcddc59f789379464fd5e5151e64f9f0df740f9b5d81c96","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOoovbeVHevxIThUauQkGJEBY3D2cPqy8f5sp","3d1d4ec031df7268d839a19f44ffcfc00576941fd011fe67e4f99b7cd751e5b8",1517,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaTnV6tYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["hood-sack","73119234f31426f0faa914c63b819419f737d8742aab388b1066a2babcdbde30","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlvwGJurWYxAsuC7ofQn9pM45OD0ERqkdBXJU","04693b86fda1ad5ff5351f1a47fbe74df8204a23c6f5b06fc964ccab4853f1cf",1508,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCHeiNi26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["hooded-cloak","be67d3b54bee2a7c7e3e409665d81d834a8f90df83a1027500ae49d95ffc645d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuIJi2UemvaQu94EYJs8HpxVzofny6iPtbgC","e6b48b0a25ad954956f9b8c2b4f8e281b4321d4f6a0b5c63ec11bd314166c099",1370,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5j4lVT797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["horns","41f7e456c376fde4cdcac4ec6d8950c28feaf11dfe2e4602a57567ed35c786e0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ521OHh797jl4ubX8xrRqTZasyMp2WA5eLGUP","1e33591de14e1d61bb105ef0b0cb0353b81f0b59d586b0b6e07c0ff2c1a27190",1058,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvfwvqoaEmSnXwslYEpV1yOeNL8gMtqhjPdf3"],
  ["katana","5fda413c360f936690854a0568536cd43b36dfbdf0d094ebad6f299a32e4a787","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ05tr5CgrYldRWJcD6vE10SjNsXHeA9pVMfQi","13d95c171c0c6f26611800d374577bcd347c5b87950798ad9eedcc58c7da99e9",2017,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZoLCkVaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["kerchief","103b508c7472bb2f003c3a66f1b2379631c8f4d366222f0566cf4e1512a3995d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhOS5IaMfUBdnwAX5LTajlNc4mrgzi0RJtqpM","9036bcc768a838025d0f55737c4d596f4b3072ce6653c473478701e54486e326",1454,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOhtYWJVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["kitsune-armor","83acaf0fbc73433e9242fbe41f4fd9fbeeaa234d157106e350e5ef2eaf9e6e86","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgH9mdocU9cpECTimBdjaqbNn7vQsxGR1wLk4","c7ab47d7144eb7c12e25ccf6fdc5efe8396086a067f048c26d6c472d748d108b",1692,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuAIkIcCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["knee-guards-08ae216218","f532867820aac6843706bd4ed83a035108f22b5672f08baf3ca736b4a3f042d3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDy42kVJzEwoh0WXMnscL279N8ayVQUCbRzS3","7263fa59d95b20e06e1ea37d17983c98fdb347b077cdcc38ce5142b67e5ba06c",1522,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrNrPtNhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["knee-guards-11435baf75","411db3b6e69bec70048453ccfcb29ef6a4b353ced2ad72d7891dde21496de947","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyVSCv8ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp","47547c6a5dcec986c8c8bd6f63435735dec16529827f8566c1b45b0be32a5500",1376,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoLAae5Z9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["knee-guards-23d7767d15","3370af6bbea7eff478202f5648710bae911221f4fcd3554cf163989372c7cb69","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUR0Pr5ILCIhwPniJ69VxpvAbTDWkOyGzS8rM","cd0c133cf22c42d21f4147576d24d60cf05e06bb0d0c9bcb632c777985459e52",1371,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJExnSseLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["knee-guards-6729338908","533d3662a93b8d65de604498d87e0815d0acc3405ee97687a37295d330c0ac51","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ77nu6ZXKPBOUWGyFuM4DlL1v5HNTZhkte0z6","f36d84e3e8a1c9f8b15d607697a5529c7a3849262a818806709b5cdeb869c149",1369,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3fnkC08pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["knee-guards-b0e2874ab9","35ea46debbf6dd0a7fe6764adcb56777ef767c81641050ec5ec2a04409449109","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg40ow3cU9cpECTimBdjaqbNn7vQsxGR1wLk4","633ae71779f8673065d31c7dce254d2012511150e07ef05788c9f9971992d160",1543,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWLEPe1ovszvj71yaSYC0MDOmbko5q9JAGuLH"],
  ["knee-guards-bbe994028f","4d0de431525eeb5f5380a4cca05215a7d4b577c1a14276bc927f5be577877f47","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxuZGXnWZsq9k0Von5rUfP6OgQ2TyptCKHS4u","35358d32d0009d74193e134a4f3f817255eabc40eb95f3d69d89e583566db46a",1573,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqjoaB6dkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["knee-guards-c1801ae400","51ff309a0331e593355c8f6eeec25a4e8fc3bf9df819b720279677983984a285","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJesqT5tyV3OvUJQExAi0bGoIZDF74LqSnHRdp","87142caf58ebd8737e9deb44ad8a1a2a702c0eb6ed2ea4748453b71f304773a9",1371,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbGSK52AtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["knee-guards-c514e1f49b","6464dd826e5d54213b0f14a28487e6f09b37be352fd19f24f4afd3de01c23fd7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJa9Uo8zYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk","630b8228d9c24ea2fc2cbdfa1439f32ebac3ad65b5da5c9984e590d967568a3c",1143,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgqdMgcU9cpECTimBdjaqbNn7vQsxGR1wLk4t"],
  ["knee-guards-c9cb3fb1f0","68bcf3c09da9c72e45a921b3a2daea8d2ad7d4418589280eea2568e86b9b081b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAoJeNBpKeUGyX2kj6u45AOQiSa1zYH0mqZo","a9711c6853cf179fb565bdc4c03f241f7fa3700b176a4f2146a635ede967fe39",1370,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIUGYEfxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["leather","4f449e944785c2511520c98e718301f06527528ccde80d5003e3e6608cb4f3c1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg38OKrqcU9cpECTimBdjaqbNn7vQsxGR1wLk","020b59b0780cbf628cca8dfc62b98f3a228d3c8e460935771d84e9a18656e998",1790,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdTdVN3P62PI3ciLaYzgVX8FopBADxSrGmvQl"],
  ["legarmour","550edba8266e477a766999a0b367b5b7be51b849cecdf01f17791329db3e5454","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJb2xyU9AtYUndMi56GkX19q0A4PzyeIloBrEa","1cc5d9d33c4c9633abf6734d168e0b77196d9edc8331b4a885b486ab78240739",1636,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7FGEleXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["leggings","cec8af80bfa082cd46bf53ee027bdcdb43c2994ee519c62d37bd15cc98625909","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpoG1m90bKBAOsGCHyl3Sk0mZFrgWPUdjMJ75","e8e011a20364692233fc09717c2439521f91338bc59d522222e3798058f0f8cc",1545,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8LwNGbkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["mask","8dd9c64655011cb3a6a9adf3a41f02c0a17e17b0d2e8adcbec72bcc06d08e10d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunj7dZhCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8","79a8d7f3eaf365614339a40a11a8ec426ed5b46177ef34d8aeee4fe4029b48ab",1468,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuxEUImCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["necklace","9bd0ed6504b040a4455aebab7e8cd947d9f4a5dfa18509a12a2a7840f9d9b0ee","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2IPLEmnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","e0e890f6650574d6850862f02567359b0d578fba58e92defd6a81548e27d61e6",1073,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcQon7VSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["obi","7f2a9fdb0b32727f1eebb41ce0bbdf4671ce1fcb697e29da7ac5639a5a5c7bfb","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5Z9u2r797jl4ubX8xrRqTZasyMp2WA5eLGUP","0be46a0b285a0d471558daa13613b49ca3a1e275e76d6ad79d5057d5e5b78c64",1066,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnGz4NymojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["obi-knot","cfa637bdc42bfc3d62fdd46b29dcbdcd49b6891403440842ae8cb147eb111f12","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhzPpVwMfUBdnwAX5LTajlNc4mrgzi0RJtqpM","ef130d34b6e5656ec0ecc003cd0c3702b67eb505cd5eaaded3fb89bffdb74d28",1078,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmfKc2IHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["outfit-shinobi","402cbb4f79a78c1ffc0b5f742869a9993b9520a5fb6a3cb092d369c225ea607a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0OcNQcgrYldRWJcD6vE10SjNsXHeA9pVMfQi","20ffdb2e1158f02c204b3e7d24a00a4697e9c7a9bed7a9a45f352ff787fd7d83",1906,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoUMPnfZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["paired-daggers","0735d080d6bf9f06413a8bbf887fe478e78527820968f00eb7577de6f21d1cbb","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaVK15P7YYfKMcJ2B5EmWt6VsNgqxpG8OSXAQ","70cd9384cbe0c7674c65dd3e30439427d50f6b4d4a5e9d4151f41d9538c3e11f",2134,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuZYJEFCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["paired-katana","cd728548156af7be5d30ad1a94e619300c3ea323679fe523de1e7caf518f92a7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1xsLl36bo95WClq4K0wxZUmJcvThgdVenO3P","bdf519344a8f7f2c711348993aa7d644117fad365037265fee8f3ca2b49b8634",2163,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJobrLMLZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["pants","b8c63398a99808c5264208a9964473e4012c88d81b2135b538ae6309f5061146","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdlEYgWP62PI3ciLaYzgVX8FopBADxSrGmvQl","ef69523d3c330283bff10feac87711b006dd0fe056817ebc0a52be72bcb325a4",1589,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvVhgysEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["piercing","0227b0444f86d4b3183955d9d33c5deecb67bf7dfd470b929cfcaf41aa614d4a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoxE3HhZ9MPZpHJ7VliuEWDfATdxhv62SXnm4","ae75bc26fa777812bbf527debf58ce12e4978731700c6329c8187b9e24521da1",1058,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8M6dg4kkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["plate","ae977c16f6139c92b98d44be1f634f177cb2cf420d990a887f514c20cc3a0dd8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1agzzu6bo95WClq4K0wxZUmJcvThgdVenO3P","65a49e937fe588f563891aa9b95b62b89308925098a3f204cb3c7fe619fdc118",1627,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbDsLhVAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["rapier","440d0ff2b33caa53c7002744ffadc3755a71973bb42ba202e6fe1cbcb268dc74","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFsVbXoG2iOewJtjGzvNcmEX3TBnoSfMDZPH4","24b6aa2ba3afd2e055a0ace5269ddc6739f12edefa17620e93313260a1f6cd3e",2000,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJY9Qb18OMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["ring","5512476a3d49b06ae5e41bee9d632039ae4f13ef5b024eeb7964b9e20ab823f4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6melI9DfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","856733578c71daa8d39324bb33a8b12bda6de840fc6e4953ab0a08ae40ae2770",1239,"accessory","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCHJaTryV3OvUJQExAi0bGoIZDF74LqSnHRd"],
  ["robe","df005ae10d061ee1357bbd3e6c5f68229e5b0f4f8ca150bf614c1f07fc8b7676","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrnrd9whuJPmdY8zI2ptZXAoEj1c6BMKvrQOx","7e1596899876225ced566ca188adcd716b8251d4e7d528c41243c0d6569733d0",1653,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQl12vqmojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["rugged-flak-jacket","d2c4b371ed8dacbb649d33630a4a7ce7ff683b731f63c6e8c8ae1a2a99a326dd","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH6bWb2QvYURJhgs76VZtf9wxpMa13Cq0iOnr","e822db0895c6db222079313b226758d7b22a383b4225757b50075c232cf4495d",1753,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOsyLpPVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["saber","e6a471d1a240ea65922de2f7ad08015c82b85a7df067198e30003448df40dda6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2rsgJxukVH2MI5Lo4ehEfAXvZdcmtWqPg7r","9116f25ec052a7fc557a028d158ddc9b7c58a8dc0b025c2153297827c2a07396",1976,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOqHMZFVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["sandals","a3e5572ce6d6de72e9fdd312e47894635e8de42675e24c67d62252c8abfac166","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCeWUdr26OYrIJuNP1pvSyz29edFtKbngjRcA","7b42e0eb6c3881592c2c204f112f50cbf09beb1526cf6925f0d9ac17cae03101",1539,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJa7hlxhYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["sash","474b319a586ed127b91cff38b925ec13d8425440a054efe1bd19404a4d8c8824","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMSS189tsO4cexqW2RDgkE3zZbNXSFGitmnar","268b9eb523fd6c3f613b5ef11d6671f15da090132bf8848adf84a4d5c21626c1",1063,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPV0l2ZpKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["scar","0e3661c31c07aae0c0bf83e86f4d134540098110c7b5662d534ef472e1405d78","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhEAtpLMfUBdnwAX5LTajlNc4mrgzi0RJtqpM","195d276397fc1a86ce888b222522f3654788bdd0cc31a401c73ed10564c11158",574,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJC6t8vI26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["scarf","40c177a5d379c1cf65a53a8ee62afc9ebabf487b8a37ddf065c0674736dbadcd","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFyiT47G2iOewJtjGzvNcmEX3TBnoSfMDZPH4","fc71432ef9f5ed9b19323da8f0f0a406d45036d29693dd0b981e00ab29db35af",1471,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDviYxEzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["scimitar","8906b97fba1de363c66865033c494b07ab8d1848338e8f79eb8d6c96ff26ee29","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7yfrJOXKPBOUWGyFuM4DlL1v5HNTZhkte0z6","bce593d92d78aa291d1f81431d6190a88163d8fce3fc101c805f58b820929137",2008,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOqHMZFVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["shield","cb1fcad837d637c701000369d4727e789f73706a1f094b6cd13b2e3f4fd7da2a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcVZ4FxSnxBpQqGNDcTHbLmYz8uXAl3oa54ti","1bbc106c062ad16e876c7a1532cc959b7fcfa428d33001e64690fa2e3d765167",2104,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCDhdfp26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["shirt","074f6fe5e8f97dc51b01e885aa64785c5008cca11e94139fa8c7ac64f42b8f78","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4V8KjWlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3","e4b114184c6d03f7cfa24813a6c660627a74fc40181971a8968934ddc9b5f120",1769,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoY0PGtrZ9MPZpHJ7VliuEWDfATdxhv62SXnm"],
  ["shirt-short","0e8c66a7580b8efe7cf6d407325774018af389a0ff3d18ed750f9b10075bc77a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvVIPVJEmSnXwslYEpV1yOeNL8gMtqhjPdf36","7624f60de670bcdf283c8a59ffe039c45f096c96e8948afa5263dc58758ab256",1758,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJl1UMIorWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["shirt-sleeveless","21669403cae79e3e6ecce50bc8bcab714dc70454b47eb24d36676278d584be44","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdQZRm9P62PI3ciLaYzgVX8FopBADxSrGmvQl","5a1d40025805c1f797b010ddfd80214aab5e8401f9fff54b353b23b5628e4d82",1760,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlfCFQmjhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
  ["shoes-0174e6034e","d934043579e2b03aed5fedff0821bf3cde1721d97adc36f6aad9236e5edc1dc2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe4VM7KyV3OvUJQExAi0bGoIZDF74LqSnHRdp","b6d4054f374ff26c06a6ebe613607261530f519cee5a301fabff7ce316106d04",1371,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2YNs5OnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["shoes-1865000a8b","aabc1804baca16506c1c82302e69c6a1719e4322c7e37f1627433c4a608481ad","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7LWbOrXKPBOUWGyFuM4DlL1v5HNTZhkte0z6","07317b87a40fbeaf8f5f6b88aba53f826eb8e644e003095fcd39134663d76f02",1533,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuctqTHCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["shoes-1a4ec7027a","456ef7e4c1de25de107aec1ecf9f23d67fe92fd2ccdd81454e781ae6409cba03","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeZBROxyV3OvUJQExAi0bGoIZDF74LqSnHRdp","b1a77ce4871ad5166cde6916e3847c4460260abe0590aaf02a93e56bceff5093",1375,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYoX8IpOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["shoes-253094259c","32b97a88b4134c0ede097bc2f5880ecdababedf3233584daf89cf5171de96e81","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvfXo6FpEmSnXwslYEpV1yOeNL8gMtqhjPdf3","f553235494032b2decec484cb15afa4c8cc0bdcc6e3d9fc90ab14033fa70b527",1467,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCJx8gL26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["shoes-2baf6569b3","cc02f4c694399f3dc0c10cad7972230d7d5818efb3fbfc3f05e26b4a4eb343a3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ0QzAxjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","14f8e3ace83e03a6efc55ef1e2674cc0b3b79a00254bcb2da169e0e5fa3249e3",1575,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPxs7iFpKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["shoes-3212b0849b","f88e84b66f6857cf4cc34a6ecda7229325006d064ab2e942f760ce5e91363f88","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJb7nJw2AtYUndMi56GkX19q0A4PzyeIloBrEa","4374b48d284e2c100fc482c9858adb429b2668d442bc5f48cbcc2a315b6a428d",1520,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5kZky3797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["shoes-4390f12412","f8c0d58df24169411661c7f0e3c8675556718e17c7f705b7ded594e1d43cf71a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3zHg4J8pYHJX5rdkUTfOKtvu2eGIELmSWqBx","dbb042818fc1365865bd8ffcda8f1f69ba7e101fc8e5f78626e7ba754e35c1fd",1370,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJR41E1E0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["shoes-4cf4be889e","a55a0644bb3143064c331231e3491f09ff6b393e4eeb4e26df69b5f9422ba589","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3tLYVu8pYHJX5rdkUTfOKtvu2eGIELmSWqBx","ed662bad75b7caf9642143eaafd6fcdeeab9e4b46046d4cadd9a65e8a0745287",1551,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH3JDbAQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["shoes-731f9d5ace","5a262f23a422a361ef390799e4dda8900dcfdae55abe680fd05aa9fcb493d9c7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJU61x9iILCIhwPniJ69VxpvAbTDWkOyGzS8rM","17f0f0e2b9fe7611dbe3a1a42daed4de7b6e2b2e2bbe29c6d8619979f57073a0",1401,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7zwERuXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["shoes-7e25a6653a","5501a4515f8a4332061c54143d6be9187a6fbac111a4289f5d17c3471f8d4f52","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ39HhzAo8pYHJX5rdkUTfOKtvu2eGIELmSWqB","d916165a4dfd0d61786dbc06d616e87d2a20a1655bc0827e2a74004a36e0b4b6",1529,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAhr0OBoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["shoes-7f4d6ac2ed","65be1b50d8427232c8187a381899c7c05c55be8fe443d5b97a561ca4f59f3143","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEJfN3RoLfKL5D7TAFe29bymSaPCIQ846MdzG","bab649e7703e75ed3170ed84793c6171a41bb1a8f14cf8873a0b7fd3ad419ca8",1554,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDOWoyozEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["shoes-894109cb05","f683d9e6eb7e1020cfe2d4ed5b6cdea351ade7ff407268e3821abf748d0ee54a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZOKMY3ZaYQrBIUTu69nkMxWmS4ah0O7LVCp8","9e60e3d2e3f743cc4f07af87ae6e4f619f4af6917a5a37018021b4833e4d23da",1374,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH6tNYDQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["shoes-8e8ac199b2","3bf79883653a204c026b8f735cf9386b2942f9e881259b43d1e241630773338d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaZAezEYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk","2be25d4e8ba99f77fb5632c56e63da23fadd7677036cd43f133b39837e67b0bf",1376,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTcTLlM5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["shoes-9c8907d1e0","efd363d5703667abe2e8549d510e401211a08c33213ec977891d8dc8963a0af4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJv0FXXoEmSnXwslYEpV1yOeNL8gMtqhjPdf36","0417c6711ca95286facc5da6bf83b10d36e0b45173c927212c00f64fbc239eaa",1682,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJueKXs3CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["shoes-b44b0255b3","9b380bedd4df9750caa8285306e2bf632fbc4621a58dde91bb9c9932fe0e611c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzbx8A7emvaQu94EYJs8HpxVzofny6iPtbgCZ","1522a3bb286d2c9872afb31aa0ca0a92ee535b41cfe7df2daab6797f76c177c7",1377,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmO8yM3HE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["shoes-b7370082ac","589b5d3f36df977dd5c4d5ec31eee74d5f8a7259cedf446de018037606bd330e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPGyKc1qIOpAoLKbZ4nW9Rsil2V67yuFwQhq","02dcf7c9e80a8ce8abf657cca963647ed9b8940e922092b24b5f6d5b27a2f2e9",1378,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxHwsFLWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["shoes-bca0b7a267","a8ffaa91e63f15aee50f5352cfc5878c18e5ebf85e7f1c8376ac4177f546d47a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxnrm7hWZsq9k0Von5rUfP6OgQ2TyptCKHS4u","ca477d2373904c7a9768627d986bdd52b47b79575df7a6cfbf4f00d000dee9ad",1380,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunQtzdFCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8"],
  ["shoes-ca2e96f727","2a2237ccbbd139d7ca91995045b3a23e9329d8b6b16054d110c524cc8718d4aa","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIJHI43xfOewksxBoS1HQCihpL7c42Ky9uUFv","2acc99c33d91a834dc8f1cdba0147f1ccebc0351ff3fc85b62b8398c00a957e8",1369,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtA9VpdUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["shoes-d2dd2b168a","a248822bad84524fe55f58e57030acde013bda732b2032184db2dfda37a5bcf4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJI01G2VxfOewksxBoS1HQCihpL7c42Ky9uUFv","7dbeecda62198f9154e379d680cc70d4a65557df27888de9036682d61f8869d0",1378,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYRccTzOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["shoes-d6884d335d","753f4c81f5aa524534e2970a143ba532e1042da0848065ec31a9dd1973965013","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqGoDG9dkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn","50cff1802f450e551ceec261e9bedd35c98ae1c00e96dee37cae576af901b757",1369,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzu2rkMdemvaQu94EYJs8HpxVzofny6iPtbgC"],
  ["shoes-ed4527be6f","22f8f32c28c3c938a9bfca075398956d206c424fdae2ba017440682527f1fc2c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmjhMon26OYrIJuNP1pvSyz29edFtKbngjRc","7c999316f6ae44c524964be5d3c2b3aa527cf390ae2786e6242569410fab807d",1405,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJelsk0MyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["shoes-eee79e3fc1","be35aec99cf267da591f38f529dfdc4f75354888b7aa727c94f869ee723e42cd","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWizVZ6vszvj71yaSYC0MDOmbko5q9JAGuLHf","84137a1b0f730c8f9094fba092bcc71bd1c09366102402e64cceea21a56897c5",1373,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoHCt8NZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["shoes-f30e45cd9d","078b94308936af4afef38b642895b0d5cbf4ba38a0bf2d548a71ab887b8ca856","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGcp1n7RfoVrha0LP4mAS5KM7wtiZbUNXJxdC","cbdcae463c44a99fb8f6bf68a434cb3f5e8566753433146e1e56af1932d4a2b6",1549,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEJdtC02LfKL5D7TAFe29bymSaPCIQ846MdzG"],
  ["shoes-f38b14b7e0","e4b1ae22ef56f05ab3aafbdd3bfbda881cf9b41c86f7720f78cca2ab8856957d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHEveuwQvYURJhgs76VZtf9wxpMa13Cq0iOnr","62087a53a759b0d27f74f495a835533d52186eb502462c51b52f767c8ef0195d",1376,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYwh4tHOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["shoulders-004a15277d","7b65228353008366fa1a111514917414568ea3fd762c0f893b2d7470738f1913","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrtJUqTShuJPmdY8zI2ptZXAoEj1c6BMKvrQO","6d1bff61a8fdb9befadfb014a5d86d40589614d9bf9a6288ab6b7e6cea586635",1540,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc63WLFSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["shoulders-0d00a6ab18","8f381b87e555ba78734533259a15d3b7d2047c7f648cca5d354b8182ee774ac2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDyhy9ypzEwoh0WXMnscL279N8ayVQUCbRzS3","291413b1a9e985a09953aa3081c2049ceb58a7f1cbb4cd8c12bd71b7be0b64a7",1372,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvAAprxEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["shoulders-16a7553301","a4c99cd8783c0ed051586fb0f0c04acfa64e746b8b92e07d449075fd31d3282d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8nXnlFkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","3041d45d64db2e321f765dad665c15e6377e89a7b14fde839346cc81cee3e26f",1564,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHxct3dQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["shoulders-16dbe4911b","d707a3a0c82b4b7baf6f41043034568f562b7637c2375b425c9e2de095dae9a9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbayfJgAtYUndMi56GkX19q0A4PzyeIloBrEa","6dcef5bb64b5d432b1fe4afc32867f02d1e750fa6a16556b54c826a4e0bfc340",1519,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXNusKkqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["shoulders-227f4ca3b5","2e62998475ee85754429d553d638ea1a74817368b519141692f46e5f6264a5f5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzIjqRjemvaQu94EYJs8HpxVzofny6iPtbgCZ","8267070f760b3ff0ae550036837a92c0fcf7d4cd8096f71abc672193201615ed",1546,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0J414egrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["shoulders-2731655a7e","e7f216793ef544745cc8cbc2429cf46aa205d126a77b94ee99c7fb28a30963c1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMz0YGStsO4cexqW2RDgkE3zZbNXSFGitmnar","2970ceb263f5cec1ea04805ac48ab6eb7572da79493214f9adf997869734efec",1566,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJywbQWUukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["shoulders-29d7ba212d","5166b2b87aac36514489f1278d39d4db71a54cb6bc88b419dfd98b6e3ef5a57f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHmDBesQvYURJhgs76VZtf9wxpMa13Cq0iOnr","513b6e441fe445190fb9e384b30ffd39d0a8354333a3fa86c7e5868ea42face7",1551,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJT27CpV5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["shoulders-41990342d7","685e2058d6587e65e8b4a0466c174c08276faa423679b9055ed0078bf0142ade","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnxssIlmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","eb034e8a573ec64bdd6799c0174dd13a9f350999af30db22aaa698d43af0b089",1530,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXSUdVLqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["shoulders-4844969b1d","d06070a4a08b0de9438e50068b7e03814bc848affd692b570bcc994a47bcb133","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWLXlmrMvszvj71yaSYC0MDOmbko5q9JAGuLH","e9eb0c97b3a4062c82adf2dceabb7f8d786a0e1a0bd4a827f90c179c5b3457f6",1561,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy7iUZtukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["shoulders-5d5e6c5ac8","f46580e798dcedfd9e1b8d5311c5fd04a776b17490d71752b17bcbae1968340f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQOPldtjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","4cf8716097bc04614419814fb68f783f14b46d4be3a8e634e8c8ba7dfafa1f13",1545,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJm8f71iHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["shoulders-62e03df581","9c86cef8e8c669a9d062f9b27159c858dd047760a0a1fa82be87467f452bdcd4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeeqnQYyV3OvUJQExAi0bGoIZDF74LqSnHRdp","38cbbba0c88f83d8284280d51048c922b5afd46d2fbf676f10112897d7c87d25",1526,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvyoitHEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["shoulders-69bb6e7dc3","3d6f1b1e20a09e691995aafcbaed7b68b1a769739a47174bcb3e250ca5a055e6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDUOAJ3zEwoh0WXMnscL279N8ayVQUCbRzS3p","c706a19e95da9e1b26dfc891a2d5fb09c322b3fef8941485d371684bed173887",1350,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXkMmhMqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["shoulders-6fd43753a0","9250c20b0803a8fe8e53bd5c14e01e3d3ce1d36d2c068b274106d91f00a47566","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeFAKIkyV3OvUJQExAi0bGoIZDF74LqSnHRdp","94cc70af7b72e131a20bc6272b0e5eec6fc06ac0410eb34fbfae5b73704b66f6",1391,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJevkmweyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["shoulders-7b45e90b73","dbfde8a5f6a9e797c7e0991c8f22809ebcf1217bf727c405d9a9a69437b3220d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2lPUt8ukVH2MI5Lo4ehEfAXvZdcmtWqPg7r","3a6779e3f5fd412051d517ecf5ea60085a4e359cd4b5ce3785e0ff4ab4864d83",1551,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0LnrQagrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["shoulders-83522ad5bd","0200283add7a2a58481a4bd270c07dcda1a22706f39e25349a7afd9d80dd8912","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2nFWqLukVH2MI5Lo4ehEfAXvZdcmtWqPg7r","40e2f241201f9c91757ee6c9562d545c17b1c23e642c9f1ee3af3300c75b5fc8",1344,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz0msyiemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["shoulders-90ddb9d770","23d06c392d4703cd425c4736252b5e368d77a3373e5876ec80143a3dab680cfb","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHGohMuQvYURJhgs76VZtf9wxpMa13Cq0iOnr","c33bd255674460f813f230082e65bebaf9564cee42b5cb640afc78c73d7095f4",1526,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw7V8w9LT2j854CWbaITZyegfXimvd7s16cO0"],
  ["shoulders-b2f0547b1c","f715955a70f874401e433144b6e1110e6a8c47f305c7f54bf93b4b3433e6db8f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJP6Ylb3pKeUGyX2kj6u45AOQiSa1zYH0mqZoc","c80d672b611445dc7e6f443957e8c4668ceee9b85cc3e248bfbe4edfce9245b6",1308,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjmgfG24XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["shoulders-b61b42c04d","ba57a2670ddb3179e05628ec909ebb630094159599a65b090384dba9cd645608","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWmBNNUvszvj71yaSYC0MDOmbko5q9JAGuLHf","d863b6a3e6fb7efb25ddbb0bc7814b2524f42ffb895d616479c830374147903c",1524,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjI3TbOHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["shoulders-b98cd9dcc4","f61735504ee68bf92c5c1616b016cecf056d483d3d19063bfc2d30c3db4127e8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6WccvBDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","5eaf6dc5f199a62adf6a07febfb3465030bfb3b181d95138e6d64673a20404fc",1113,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnZ7LOOmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["shoulders-bb757f43d4","64ba7f937f114c1018a4b444ff954ac81155e3b30c7eb5900d66b0ad629e70fe","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8Bu6d3ikkp45TvAnoIBa0rtCf1lbyXYjVKQ2","d694e5abe99a5f74f8942148280deef21c14fc4c90f4e11ec89efe72ad80f4de",1548,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJupjrQqCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["shoulders-cbd1742aa4","d78750890d0ab6d72c18305c438bf69b3cffdff35d72b8ef1c6a7defeb4279cc","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrVmBAmhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx","f23a6b2b3820b9c624c4f319cb75af5f5dab0eb80ab54ac18fda1cb1600c8a9d",1403,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmPSVnmHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["shoulders-f102c97942","575381ca5362a7c5cb54d3a806b46806bad72d0c78dec66fe8f96bdfaffc2233","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6B8EvSDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","1d927a3f379c0be597cfaf995df856187664126396501ff7ccca30bf809b0953",1547,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy9KyvcukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["shuriken","2076b649aa3a8899da5ea6932e00150529abe3012434d996365730ad959d8632","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYkUYRGOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d","30d44098da4f0eb24448cb773e113460886c370691a91406e898820b1137cede",1690,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzlJIFjemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["sickle","40e66fc2cd0c17d5f14ce5c4e1c2d10c34f49a3ea396c183c809aab80b07bf4d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ37lH518pYHJX5rdkUTfOKtvu2eGIELmSWqBx","29db12e5b80511ca3d68a579556fd4f1ad79b486f65a02fc7ef90453fbc10757",1181,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUWs11ewILCIhwPniJ69VxpvAbTDWkOyGzS8r"],
  ["skirt","2cc2acbe21d922b1e7d50c3ff1e9973cb19016acaab68667e9011a6ca3a5b5e0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWLpoeHovszvj71yaSYC0MDOmbko5q9JAGuLH","5289aa29f200b54df2e4dce4ccae4c3d52274550d5d5e33c888e4814b3a2b793",1553,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8otngXkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["spear","152ac7efadcb986662bf43f8dcbcabde60d19c5ce277f74f67d61f862ff42060","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyfpOisukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp","9b52d7daebc38bfc8bdbef42731d12bfa37668f1df517fe617bb0dce616a613d",1917,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJT1cdaF5IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["species-body-dcf7e37cc7","561d9077c6c2e96fe0cbada78eb5d81437ab40311b13ea30481ca52cecfa12ac","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAaRupAvoZUC4muiGcQNzjfEndY5y1w20B8hT","9f558ea49df46a5ce7572e4beb382d4bd37e446650da71654f9bef2b76da0608",1391,"body","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvhyf36EmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["staff","09b4f4805dec4726e773f5262429dee2c3329561db41e06c46950a95911d03fe","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJElVuqaLfKL5D7TAFe29bymSaPCIQ846MdzGg","b126f551247ebae6b4ce4acaacb5856a2bcdd81bd8db0c321e409beef97fa390",1312,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz9t3nZemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["sword","bc9c8be48cc40e190f1ee780ebdd175b3a3413df3cfa69edd87b30d59594a99d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJr0rJeuhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx","ecb0068146436c64a03997d029f3e282fd6db777c388c7f179aa9271e96cd989",1917,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmNF0B9HE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["sword-arming","0bce9861370f9a29adb2c8e42cb1f2a78b44abf4625478c8b723c1a3d2a21fbb","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGgcmEUcRfoVrha0LP4mAS5KM7wtiZbUNXJxd","7d3cc05390c8e29c30a340e6710338044f7aa3a5d0d71c57d9fef00ab106e41d",1966,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGgvKqFRfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["tabi","318ada25b23a707f4a3e72b908bf44918ebdd69e3536532a4c87719945139246","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEjFYksLfKL5D7TAFe29bymSaPCIQ846MdzGg","bde71c2ea2bba32394f110293927dfc5a9b6f5fe16dcab8e2aa6c1c7fa3cfd9f",1564,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuIxUSnemvaQu94EYJs8HpxVzofny6iPtbgC"],
  ["tattoo","cb9bf3558ffcb5c94bcf8170c5d16277520771d453aa5bb54c03e8ac6d304cad","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPgdbUrqIOpAoLKbZ4nW9Rsil2V67yuFwQhq","da15ddbb9cf4a174b2fa94bc981ceef3deb79c16b2fb2657a8f4a8255fae8a29",582,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuGyEoWCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["trident","2cee8a8bbcf77f81eb922f88a8f57cabf551f03313215be72713044df3a563ad","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeI1XetyV3OvUJQExAi0bGoIZDF74LqSnHRdp","6b94c3e6c4efa612f8d2d6f9e29578a4dc761e64a6c3c56979be9b8aca707f67",1980,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJT06z695IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["trousers-023b82a0ad","dcc2747962786a98757276c604084185b7eac63967d142644dcb0ac4d1e3177f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUlZd6VILCIhwPniJ69VxpvAbTDWkOyGzS8rM","5ee1bcc3d0dfc2ecb8d6433e9de477f0c0f7483ed623055fb42b2375348c5415",1749,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQRqCZfjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["trousers-0a53cfdf4f","540d53d66cc0d1c4e9c2f6bef8b4a109428e76e4157a4f4b4ff11f4bdbd9bb05","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJW1wBV0vszvj71yaSYC0MDOmbko5q9JAGuLHf","acf5c8a6022861f9db49beb4ccd620e2e34ffd6fa92af722eb2d1d983d3d7f2c",1733,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjG8H114XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["trousers-21e129b314","465c81c3795be87166a88314412be35908175427e2d67d1ee5d4332e430cb797","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHFUoRgQvYURJhgs76VZtf9wxpMa13Cq0iOnr","a4a3d7a482af61e9b1141ec0d34bd25e4e8c505d6ab1ef9ae82bfb3557bb4123",1579,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqpPmGYVdkOZgJQ8mGRcdx3SsWvPelyYFTt5V"],
  ["trousers-22a410d158","5b18a8f9359dadfbca6cbb07d11f8027efbae16dae60da96b4cd74f822a56342","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxJY5URWZsq9k0Von5rUfP6OgQ2TyptCKHS4u","86d8a1caf47a35a70f0bf68ec9f0acd238077fd2a8056798ec403519f0d863d2",1605,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSDAtHt3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["trousers-2820a8c8c8","9e1ce01dfedd2d48b0f8224d60303acb78c6741579970d7e3bc32afe73409553","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3uRUZe8pYHJX5rdkUTfOKtvu2eGIELmSWqBx","acba9460fd4ab4442a8e6a998f3f225652f30a5109d84d6d63ba163a81f91bd2",1575,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHCJf6LQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["trousers-2b68ac7e5e","53b15bbc20459ea4c7d21b86b371f57b38618735c4ef2e99baa45b79af329443","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzWWyskemvaQu94EYJs8HpxVzofny6iPtbgCZ","75263a790a16d89fe429746e7f3a177d5f041d197257e0a694ebf48fe24fa357",1579,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvCiNI9EmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["trousers-2d0d87cf7a","dd6fcb4784baa607c821fe7181ad57699c9c1554b92f3fa3e88d3f5c6db266aa","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ11XZdJ6bo95WClq4K0wxZUmJcvThgdVenO3P","a86fb3186a568e343758aadd9e5f1892e85c27e159be6766f8ab02370764bb42",1724,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8BKCgCbkkp45TvAnoIBa0rtCf1lbyXYjVKQ2"],
  ["trousers-318299e08c","be3600a7959a48892a5e8b58e30858371c8a40ecc5dd1ab55865e00bcd923991","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYxw82ZOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d","c7c2179515dba3795eee20193cb417c98572c1d76ebe3e3a5ba2f62860f66b01",1512,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcz1HYWSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
  ["trousers-42c488ac1c","4bc3f213527326dbdcf3073bd2b2879765874f0b895c87e98eea5c70e9a9e264","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJylpZ5lukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp","66436b1e6f35c5a1d5c6370e98fee83cc34ce87bcf4a1faba0b217a9728ea116",1572,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5mjWPM797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["trousers-4469958937","1028b839d2559c75b49e12c41e5667d33668aad6450586c268442adcdc68a475","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuiT3q5CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","bb451d8d58b038ae096be30366f243893877d08b63f525c627525f84db70ec5e",1582,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQITWiAjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["trousers-480d2a73d6","c8f2291dd8ac05749d0391a2578500d0657d8fa5e54a064ecfbff398d77ece95","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJug6yRZCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","a47cca997144c9c6e1c1a9c3f852e4983dd85c45703e15961cdd243e5b86d170",1744,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxynwKMWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["trousers-4897a7b307","61c3a5041d4fd81f4046b29c4e05161ade16326a318986974e00b9380206adec","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQpZFeEjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","1bd3b9a44354f711af3bfeac382c7f8b9eb49d67e15277efe7b614e7170ad4f3",1601,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjgHzZz4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["trousers-4b91793088","16ab5ec3948661bf46f2da51b7e8174284671a1eb38e119df789975ce215722e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnsFJpymojJ0EqeDCvBrNmZaXVdY97gSpOWiA","b651a29347e0459f8a41dffc5f1f65a3a9a7c22ad6c88a4595d961eb7f824420",1584,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvMRtz6EmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["trousers-60b574a597","e16d5bd3562bd4b243650ea68bc86f39bd7f8d19beacbfac0c02b21a8a49e853","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7gWUGjXKPBOUWGyFuM4DlL1v5HNTZhkte0z6","1b42d3977f25a8164f9c41e808a88950080ce4219888a3d9746c20bff4b9cc0a",1557,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunUWnyuCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8"],
  ["trousers-71d114960b","f052fcd46cead44ea26acfd2a5693d07b83b0175ca709aaf389b36bb92b3fe4c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnw6gsAmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","c3855f89ecd857c1c38478a524e3b562ca7a940eedf4bd80993bddcffa1eda45",1601,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAajhqXpKeUGyX2kj6u45AOQiSa1zYH0mqZo"],
  ["trousers-855fca3b1f","7c20b81da6ef1ae031acd7167623c800ffae6047ef72f9beeda3c95200d5d2c2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3rPDQi8pYHJX5rdkUTfOKtvu2eGIELmSWqBx","13e5227b0e5271b7a8b3ad382bfaa336d6a27916329df22b980e42259cdf7fce",1625,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOqj8BJVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["trousers-8e1879c02a","b8cf655148289a892111629e6d17945a9ab1700b6bc5657d1a6baa0e48f91765","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy21qkjukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp","05b3f3511126d1bf178e5928bb172196cd471028a6856261299888a79833a8be",1711,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg6CZW4cU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["trousers-9f5a897a2f","fb3e6e056f470f532b8c45b98931e041cff8fa4af455995fa208d641f6a3f8bc","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZBIKuZaYQrBIUTu69nkMxWmS4ah0O7LVCp8b","80f129ccb790dc216b5416238fc258a213f79c2158355abceaf4d7e427da24b5",1667,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmSaomxHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["trousers-aa3c67df97","16f992b6b0f339d1f583165ca2fe709e32df0c4ba21d421724c4853e6483480f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTXbMPUn5IU29dZYJPoOKSh5vmlqatMub3Eig","269e8d4e0c9c115128363d559f1ec31b6a2c29f4dc1b3cbf7f9aa5b982b90b29",1665,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVRSCiemF2veAXohUuE59nTQHRJIYjtiG18aF"],
  ["trousers-aa4ff3aa03","587b3c942bd20a23d28388eaecbfd5eff6c9e4f554a7930e950d40ffc4cc94f7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOGzrCeBVHevxIThUauQkGJEBY3D2cPqy8f5s","ee534d10d69f294db64abdff8c536198ba1b5bc594ee85356651739481f82ebd",1604,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyLEsKNukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["trousers-ad6ea0e22b","ec26513ccaf47e4b8fef3360c8c518c44780c16a968edff135df82743aad28c9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWLTNzQpvszvj71yaSYC0MDOmbko5q9JAGuLH","3a68ce343518f9c8b6c793a52da1362908055e572d38f8f70cdde2bfaa816296",1562,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuf44s2CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["trousers-adbf437f5f","36d6e6c28bef22622249c9c88fb03dc4b357d2f0bb8fc460ba91dae88c4df523","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhiTYbVMfUBdnwAX5LTajlNc4mrgzi0RJtqpM","7fc30beb9d668344e40069831d35d351b9eb6b7fad9be7a86d96599373e77d73",1560,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAGmZj8oZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["trousers-af7a223eea","671d99ee76d54d5fe695aa133f5bc4e73fa1477785c2860b159cceeb04ffedac","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6el23PXDfT5pyNCaUruzhPtAJqb8Kj9mc1nl","3bb7b619a4c449e18887f15a3830339117df352503f2ce5f606afc867902b5e4",1714,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjmM5pM4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["trousers-b23e68e349","1f035ad9bbf93db3ada03893acd3411e2a41e4e6e339a458a3f2dfac91297ddf","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2ww1zBnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","364c0dcfdb766017200d66ac456782c540f14801a7b997b024c1b91ddeed2c75",1682,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUWaCUsILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["trousers-b7f297d1f5","5163e8acb9bb4ecae6e64df14d7aba368e9d590b1af04b94e3073524fb67c430","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWxQF4Fvszvj71yaSYC0MDOmbko5q9JAGuLHf","91ab70b9b69b46e07aa08de0f39b28d526f8bcf35803bb20493b63a0bcd6bcd9",1539,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qOhZPf797jl4ubX8xrRqTZasyMp2WA5eLGU"],
  ["trousers-b9a73b5ad1","7b56dd8d735c97a2c20428289a80de7fa1d055bdaf5d5f1f239aa12052c7fe57","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjsPkKh4XzPI8f1v96qBot0Q3wsUp2nxu7SMb","64c620cdb783f036a29274f01acb8df92710102c35455d7f9929973cc997eb5b",1586,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8M8cZakkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["trousers-bb15e97355","7eea94f765a768f738c00c7d9c8b473fea6db32e0bdfc3926c1bcf50628739d2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6JG1PkDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","16f8e6221e5cd0d5a3f915cca22905fddac7a353d9d0640212141ac57536d054",1578,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwdr2xoT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["trousers-bc45c3cdda","d11312f0f92b94096d69d27dd72212b8d695469ed9c7afc13cf13b43f2c810d3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYNLEo5OMAlNnPZ41ev6fCGcFK3hmjX9I8W7d","d5c417b49b96dba9c77336379ae8ee3ee998251b869096ce013317e8943235a3",1603,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMrXrvitsO4cexqW2RDgkE3zZbNXSFGitmnar"],
  ["trousers-bf12fb7390","d382b8f393d772eb7f91b9e24bb9744944805ec9285bea5143aa779e656300d8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDOVaRGzEwoh0WXMnscL279N8ayVQUCbRzS3p","8559b19b2880aeb18b57098a470cffcc172b5744a0c100eefd812a989b96a3d2",1560,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMIT7LTQtsO4cexqW2RDgkE3zZbNXSFGitmna"],
  ["trousers-c3da9ca168","e11de196cd49a106b8aee20ea575f91bf904e5a97ce799449f411a57626a5040","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuvygNfCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","d4aa82e66184b81b15e5ee5fd5ecc6630e4ae91d5f9eaf57f8cce0faf4d05caa",1559,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRHuiIG0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["trousers-c6cb77c8eb","c82973ae7657264bbe51ce78e4dcb144ac9c6343b8aa4a00c355dc2a3b869b05","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HH7HE5nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b","5845ad23f49612fc356f8087df40a64d13ca804821d007ccfda7a4ee7776d00f",1560,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCS6b9126OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["trousers-d3cb9a37d1","2e919c53a81c0b5a2bd50ef38e7a36aa114c0c61f55b5770f838013832c6ce30","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAaJcFZoZUC4muiGcQNzjfEndY5y1w20B8hTW","b7e235bf5b0e740c031a48b3409676559ab2bcb562ca37e372cc020d9488a29a",1602,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQSLEz5jhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["trousers-db1d2b25c7","173d0e48eb83aa1d7578c2b5d771259341f995d25a02d2da9113aa2214c04e7a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJI2khmKxfOewksxBoS1HQCihpL7c42Ky9uUFv","e22a368e6c3cd0db793296218b8c98a0adcea6aecca45ae4ada96710cc5a3af1",1583,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCfvTaa26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["trousers-dbe834cc47","cac05f9d023acb347eb6af04d96c433680c02bc5310b6810242ad8ae643e7563","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTXVrVlV5IU29dZYJPoOKSh5vmlqatMub3Eig","d833552f176b99cd0221390d9245bbf6327a63b1e74f0fb9516e90845a5d0a6f",1571,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2MtSc8nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["trousers-dc67cb83f6","8602682103ce66003eca0b285f5f242701cd5ed98a988b17ef68443202d5375f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIbjnJnxfOewksxBoS1HQCihpL7c42Ky9uUFv","fb3d4dedbaa295410b7ec87b1c0ba74af462b4f9f78707281fc36eff8b28c8c2",1587,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZrsTQuaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["trousers-dd5cb518d3","5686b916e806464b41276c6cdbc5919b6fe798827c2d57318c970985140f3aa7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgf1OtXcU9cpECTimBdjaqbNn7vQsxGR1wLk4","779d2b6ebea32ed141500130be8b1667ef96f404fb921d801a81c0490657fe80",1603,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8Pl2Iykkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["trousers-e12e869ac5","be9da74ea532b037c9c2b5a19fbb6b374c844e09b447bdfa532d01dcac281200","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJp92KtIbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","0d4319c569199ef88d19c4acdf74deff5cd2649fece1f977edafcc8086a73b2a",1623,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPsnIxJpKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["trousers-e56e4d7f39","531e04669cb071a1e112096e8d8dad393904ea811094e2b8c2285443d5cc4309","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQPZi4QjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","f7b5a4abbb8d5d1e37fc6aa62fcfdff6c53e015362429840ad73d99ab799e529",1557,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgF6uJzcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["trousers-f1dae84c9e","81087861e22bdcb164a8c9a17480acd4ee805bc3d9a18669de4d6932ab24801b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2xWnGoukVH2MI5Lo4ehEfAXvZdcmtWqPg7r","1ed54037884d19098e6b9361724d2974d917014403ab53d26fa70ccac69a3b72",1500,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2YZbjfnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["trousers-f837170e44","213ee7cef1ff656d6e14116e286feeb10181292b16244d87d559260c1cfb9541","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMIW6z9qtsO4cexqW2RDgkE3zZbNXSFGitmna","4809176c299a42d7ab92a5018b3c678ff30998ef7ad35b9e4fa6ddd0f0631923",1722,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5gDpwD797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["tunic-0660af8880","4b543b2d3e6a3a09eec73081cd9dee603404c6dd158ab04052cf7bdbbbe004a8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOIWtjaVHevxIThUauQkGJEBY3D2cPqy8f5sp","1c575ad8de7256370fe4bd01e449158aa700bd619d74b7439a94ed5585f71097",1729,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAukXxAoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["tunic-08a834ade5","b346397a67842465b229e6d5c062a2c80d1bfcd76d5d9a1a3d0c9485f5cccd40","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpPVv4RbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","0a9660588f285b99246709a641a25c44e136447e338d986b82209980ecad6a0b",1695,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSk1ryQH3jWrEB7TyZlmpoAxMK5Qi16kNPVJu"],
  ["tunic-094abfd753","0e38a9bdee446737c63fcf52ad66d8b96bb7027524f56a3cc044c4bbf4a7d731","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtZTguTUYJDfpFXWm3nrcPluEtIZqyLkaSV1j","412fc23050bb1e0a14879a7fe0e63b8e80a4ef3c6ca1257d494292f0d97fabab",1796,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0SCwaIugrYldRWJcD6vE10SjNsXHeA9pVMfQ"],
  ["tunic-189292a203","26266edddcd892256430f9844eddab1db9b7f5268280998dfc3a4e84df6848d3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOXiljbVHevxIThUauQkGJEBY3D2cPqy8f5sp","2ab61cf2ebd24b5282f6fe12733d69af0c65a61c4b97bb619bde2a02ee40baa7",1751,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFwMODwG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["tunic-1948e61ecc","d56454f124d3b27a7df8246ce6a77c78253c23bccc25d8a5e0e4866ff736350d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2m9GnAukVH2MI5Lo4ehEfAXvZdcmtWqPg7r","d076ffecd4e0eb3bff29edafe75a0a379eff81bd48e8f46915ac68842d22f35c",1565,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeBEPE3yV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["tunic-225c182e5b","36a4efbb900d3f1e763172b8dc4e716eb75a6e48f3d1b52fabdf1b6f642128bb","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMIlSWarWYxAsuC7ofQn9pM45OD0ERqkdBXJ","5472066d0b12213753742508ab9c965bc5621178ad28467d7e29d8b19fde0a02",1677,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaUhoIzYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["tunic-26461ceca3","620885147c1e48e7354d509ae0fbfef926a10ed303704bb031087fce031c3f97","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZeqKkZaYQrBIUTu69nkMxWmS4ah0O7LVCp8b","1803ae69875ebeda1b0cb39d3e4eea5f2afcf3da3feb7ed563c72cc471bdd31f",1655,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtc1JdOUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["tunic-27ea02d016","d161b6377174465e07bf01ad723bb1f56d7028f5ba39b440136659b809c5b0c0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEDEBMvLfKL5D7TAFe29bymSaPCIQ846MdzGg","38289acb3aacd7d00c999ffed6e7e0c4b1de46401c16db8b14180120f48fb9d3",1533,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOG65ivlVHevxIThUauQkGJEBY3D2cPqy8f5s"],
  ["tunic-2975fbf51e","4558e312af522dc663ff398daf69f6ff7f4dd4097ed0b7373af316fc16771d2c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJd5Wwn5P62PI3ciLaYzgVX8FopBADxSrGmvQl","1d5cf0047d652d87f6a9931a60e646733a64f479598e5189c0abcca7f36bee9d",1559,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ41LuvZlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["tunic-2ab9a7891b","bd205ac5d7bdd48c90a8e600ab527b69c9ac9cf1f6db7f7336419acac9bc05f8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjwQoYF4XzPI8f1v96qBot0Q3wsUp2nxu7SMb","085edbef8006bc5d9b0443d8ad0b0485f911b2cfdbc1f30a5970a989e2ea1e40",1534,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJC7LEYg26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["tunic-322d8c739b","c44df2d59ad3ff24379dbd4c007987f7ddff315c010c6d2715b7ea603660be4b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAiOOL1oZUC4muiGcQNzjfEndY5y1w20B8hTW","119655907fed182a7c2a19a85f29d301fd109ebf915a16344e9231a085f9a5f4",1781,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVfA5iwF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["tunic-358d0c64a3","8716b7a1ef02e6848c73a5aec9b888fa0950f52a0b9078db28caff3edaf28233","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoxbufqZ9MPZpHJ7VliuEWDfATdxhv62SXnm4","14c9fe8bd744908f8cfde400d40d78489d0f5809b5bdc283de15925fe1dc0a65",1746,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ74lD2UXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["tunic-3af7f8de16","14c051509760ec2ee0c91541c58d041ff5265ecc670af65ac6c3aac10e653413","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJerXB1zyV3OvUJQExAi0bGoIZDF74LqSnHRdp","54926ef626a95adce517d1c54f80e32a66f5bf5400a60baaaf9a8cf93f73d966",1766,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ80qw4akkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["tunic-3d73bd9389","75ea66010fc94d5b3837ea8c02c718610efc7c7ccd7b055d138a11a388b41e35","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlFixKprWYxAsuC7ofQn9pM45OD0ERqkdBXJU","947f39265a187cec9f0ba562d405bec05cbc7642fe96d9ea676ba8b9cdd53933",1431,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgCbpldcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["tunic-43ca6c36b9","63da3ebed6a2bb9af6f707a023d119739ce6179703770d6a1193412be3686262","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlzXT6IrWYxAsuC7ofQn9pM45OD0ERqkdBXJU","b3e5e652dd9c1bd07b01521a1d42f0dbb2e4ee135855cf413ea806abf60fa03e",1649,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhEikTiMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["tunic-471495606c","de095f4677ae5406e144c860abafad493292a7b7f94936c8387824f0aadd40e8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPPAtf6qIOpAoLKbZ4nW9Rsil2V67yuFwQhq","5904732c65ad9e8393057ba69fefe902a6d8ed972fcbe59fe31242a9476970ad",1789,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCqYw4w26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["tunic-499b33e637","feeea4029228fa37bd1b28f25a50d6a0430796b566e948aabfe6db72f420dec4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnqsbW0mojJ0EqeDCvBrNmZaXVdY97gSpOWiA","b774b87dc3b4ebf0c14d28cacb304ff354233fa912bc4b956898f31d6c3599df",1652,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeaJWswyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["tunic-4a26501a2d","82e3533bbf953608cb17dacb174913d13c5c6b93c1bdf6a7797689773eb0b097","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGN5yQGRfoVrha0LP4mAS5KM7wtiZbUNXJxdC","f0c661018b16df4b982c97099bf654ae87f2bdad1c998e6cbc6988f51a3c25eb",1767,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2SZmhRnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["tunic-62633dab7a","58a9950add6f08f4053eda7ac4c2f29aaa8a92fe39847eb7c48e0930c4687b39","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ032f3OgrYldRWJcD6vE10SjNsXHeA9pVMfQi","6c1f54e7dec6bc90c58622c7ae0712b113ad32221bd130ea2d6c80fbd8bdc189",1781,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlcX2ForWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["tunic-62664150c4","6048eb5721128b6cfddb04de21e2437173d8c0c31d4f3dd9ea2e39a248f2a2a8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbFUO8HAtYUndMi56GkX19q0A4PzyeIloBrEa","6d483885b5cac5f657e29ef47c371bc45f4f98e5a8541932d9f11bdf386044f8",1672,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxMNANFWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["tunic-7115ecdb31","7ed8bd30aadccabd8c5e38ec17e6ebdd5606fd919af0921a7d0703f99960707d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTUT7SI5IU29dZYJPoOKSh5vmlqatMub3EigH","1310e2ab57fd06aa07ad07248947c00a8363b476264a4f068301557ca080abde",1786,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbSbuINAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["tunic-71bd1bc2e3","dd6130d9d711356f2808e417a1c3544688c06bb2436cc7dcd2cafe090e9067fa","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8g2z1ikkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","7c93908539aec3ffc0db934538fe2e2e708e7d1990dbd9516115d6d465c6f1c4",1769,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjSvrd84XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["tunic-777e471159","566bc907901c3987add56029bb107000efcb0b67b5a59c59d2562075fbb31a9d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe3LDR1yV3OvUJQExAi0bGoIZDF74LqSnHRdp","08c57c290d37be153acb001431b1efc16d6f58b4fd6372b3ea919fe6ad2a878e",1785,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoLtXaKZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["tunic-7bd1e4516b","b0232bf46c6e581e1582e30d930c3b6aa0f741395bbd6f1b524154e73c8ccf2e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1Zzl3B6bo95WClq4K0wxZUmJcvThgdVenO3P","054cdd10050db3d86aaa8383fbcd1afcdf4a7c34a6fc23c84df4bb70fe8906ca",1580,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuw3z0hCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["tunic-865c769d09","89dfc57854f762110bc0cb328570250fceca636f01edd44eef8158f4e0abd0b1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0nyK4lgrYldRWJcD6vE10SjNsXHeA9pVMfQi","b2e376ba56f6a2ef6c9c7d6dc173bbe872873abb6ffc4147de34a1c159268447",1776,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2vhvP6nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["tunic-8e51ab5340","d17cfec9d5cb56c4d486f73187151a1dd994b6a2ccd22e43f3d1b39b9f8438d3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5wzdtj797jl4ubX8xrRqTZasyMp2WA5eLGUP","22b9749fa80eeafe3cf6494c603becbefb984be6a022ab4d6e25db7abfb583f7",1789,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJj9pCdr4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["tunic-95909f36e7","45d19413bc435e038d565f68498d58348614ec7c649eff39e036e2c3360ebb91","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2q6v80nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","c34701ae8e926cb30874b959f766e79b352bfb1a0fe3de0fe7227023129f9b68",1686,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHXi2yxQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["tunic-97a397650b","2026feb5c5d0d88a6fe084fcd19a197c43f6ce41aa388b288dfafc6770045395","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGg81jcERfoVrha0LP4mAS5KM7wtiZbUNXJxd","ce562481559f7092bd09f591949dd68e2044e5098c506c29af3b39ca0d4b69f1",1621,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4gztcOlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
  ["tunic-a2f9e8d37a","edd53d5376df43243f79fc35ea917648e4417efb03d0c7886b566beeb4f7c0e9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtXXmNGUYJDfpFXWm3nrcPluEtIZqyLkaSV1j","1e57f3a080e81ee7aec84f9d78d49e5ce8e1294c0a67a5f734f33a95fba8b639",1505,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgkSS9icU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["tunic-aad010a02b","d7972b3820fd5cf39cfa9277dea9bcb863aacabb780f184c156cf03159660814","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmBgW0EHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","3999d00d832051ddd1a1c8d2c8748cb045a4b0fe92f54f745de4b2e7667fc293",1782,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJorB46JZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["tunic-ab0c7753aa","e7773b724cd565c96ee17d77a132590ad11edacd3235d20e68e7b1e900e61b16","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFtF0vNG2iOewJtjGzvNcmEX3TBnoSfMDZPH4","51c99d6dc4cf69f17276aebde25a21a9631ebdcdf8da9213362e36b2564e568d",1769,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGbkQVNRfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["tunic-af46538538","ba08b47afaf3e81f1dde59c8e87b0daaf39e9f7367d9cecc20b1e7e7d8049cd3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5xlqBl797jl4ubX8xrRqTZasyMp2WA5eLGUP","be8ac8240a2df8efbf3da3fc75341c4ceeb530684a5c8894557fb25cdd96e1e1",1559,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2r8kR7ukVH2MI5Lo4ehEfAXvZdcmtWqPg7r"],
  ["tunic-b1349c4030","c3638433a66c8b512c09782a484360b991d1a2f1736e7f94553a5995a55c7c0e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqrKeUhdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn","07a0d5ff2a640790a8913b198bc6e9d1d75e72bc83f67e2e4ddf1bb2b492ca02",1811,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ86RDfskkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["tunic-bc9aeda567","e384a35336de797442be1c47004d9905dec7fe1f29e0c0b0cb22a7c22814a669","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJt7MXYxUYJDfpFXWm3nrcPluEtIZqyLkaSV1j","1d1363bb46e78026a1db52c795b8fa426582ae44fea4bbf99e3829873ea4a7cb",1552,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5g0EYt797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["tunic-c0f8370946","5d37c33abdb778a16f9f6782221b4abc631a92b93ef01476c5ce38ab0027ec8a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8PZcQbkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","646cace871200b359c0047a2447b71630f2d12d21142353cb45638abe5944d96",1552,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDVW56OzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["tunic-c14cb786d4","7c55a4290f3620d9fbea83302defe08f4888502dfd4aa5d5775a2b92717679f5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYHcMtzOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d","b484ee596ca6c0f36bb4c63a3d476a5c7562890dfaffafb7e9a746b48cd45714",1657,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeUWC1uyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["tunic-c47c590adb","95f99712d7f0da38b29b0bbca94e9f4f9d2bd96d5eb2a989d63b66f2e2f9f416","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzqpMzxemvaQu94EYJs8HpxVzofny6iPtbgCZ","3816c626170d674b21685dada2b6b5918f9c436565b0dd3ebc82e9ee05a81ee8",1699,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSP5wx53jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["tunic-cb2485dfaa","4805e8d15ee2afdbe604dc4aef8d3b03434736f5eea84a2279e4c0c7677667a0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAgs75WpKeUGyX2kj6u45AOQiSa1zYH0mqZo","ea79017d2640429e5cb92e0848d8d08b8ae8c1be9fe5cf189a97f545ba102298",1790,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe17bseyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["tunic-cdd1bde63a","90babd520543dbf38505964c8f1898eea3e5930c24ccf389c03b421ec8fc912f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwO4pZxT2j854CWbaITZyegfXimvd7s16cO0h","ec920b6584ce9c88b4d8e1b082bb1cc598d9f2bd942ea24f24144faaa88ee1e0",1553,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3EkODO8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["tunic-d0d956cbde","e0f282846d17e029474f73c49e0d5923547fdad30aed6238d4dd2e07d3cc8e8f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhFJ6IFMfUBdnwAX5LTajlNc4mrgzi0RJtqpM","75829dad44034f7c8359c37276b4692127433cf4316372c203679355076f362f",1724,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRet6dc0udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["tunic-ddb2c12959","4e5b48fc0eaf2c110435288c1246388016107238ac12eb6fd72fc955ca60d418","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqSlFsUdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn","4e38891da2795a30988b24362b9e692b787ff59046dcf3c76362e2b5121277dc",1751,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFNlh7NG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["tunic-e2f3912de4","d0ddd942c005212631f7b9f933f3f7983dfc72008b9aa958c5f4eb7bb1caaec6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4D0FDzlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3","fdc6bf7b29730d10252863a92b03171e7ccb225cca37dc00de8825606f90305a",1632,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOWTIFEVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["tunic-e35143c718","e28025893dbd5281303edffbd33f23923d35cbafc18299fe5dfa77140bab0414","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2WJ839nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","d776f521051a361d8ada181776e2c583208a250bcce3943798ccc87d2008cc2e",1784,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmPS0skHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["tunic-e7784eb03b","840a383427d28d11d59e0527e86eba8040e7b3ce0a98124cc59e12dd23f8c4c2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzWSNIsemvaQu94EYJs8HpxVzofny6iPtbgCZ","3eb63b921e1f392959d1a420707c3e8053e166c22cae5adff603e472f73d5112",1783,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2EuHFQnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["tunic-ebb5e46730","6946bd7fbdacad91c5c5ee2e13e590c3789f57f768b5b46863086a10ff20f426","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMN466OtsO4cexqW2RDgkE3zZbNXSFGitmnar","e2b8a274d1da772f47264198c3bae5e7e2d7b58a8ba5256afc17d2bfa2f4050e",1882,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjSjHLP4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["tunic-ec99f03f0b","4cf02239d6fd06eaaeed150c900e17f83a8ec6834eb21609347625e5ede9b7e9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJI0h3nBxfOewksxBoS1HQCihpL7c42Ky9uUFv","5d99ac1381592dfaa57d026d59b2d1f347b87c666ca67db6a8813d316d2debf7",1784,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVMNNeCF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["tunic-ef1ffdc9ab","7c037748159644c023e10c68fea898223954c386c6b5e313413fbc2b731df110","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HtUhaWnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b","2ad9cad60808542750cb5d89d90bec65f8bdfd7fb7a0607a434142360b67f6f0",1789,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ20oMzNnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["tunic-f8350e935c","c72d297b0062d6628a9d0cb7b0c91457486f8e76ae97067bb627708e244e0fb6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcU2JHvSnxBpQqGNDcTHbLmYz8uXAl3oa54ti","bc5ae9f6dbd98dadbdf1fe0e4530573bb00fb702c4cfdaebf221afc49048bbc2",1663,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJorRH73Z9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["weapon-01ccda0f0e","b18e14de69cbf924f185650cbb40a5b9157bbb5b152962d3a2a05d5bd99278af","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtoWeQhUYJDfpFXWm3nrcPluEtIZqyLkaSV1j","e77cd959bd91badf46fdd360231f0956befdd840e0e29f5d9eb979313abae745",2144,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCCgrsT26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["weapon-021197c963","600ae201060fe268ec8e5d44687c72f313699ff4b9e48c36bc23d41481230d2e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8LHoP9kkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","4721e9aa8658c73139a2ba340094b8d40096a72132b1fbb75474309dc9c7447c",1335,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCKAbAW26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["weapon-049fc47f65","a99d3bf37a22106cf9d9fb9b602d132f3f929c5a4305e8ff956d3ed51a3a8362","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0BhdZsgrYldRWJcD6vE10SjNsXHeA9pVMfQi","206529abebe51e2844a3c609e04aa358d2e383a5c7f7e1395feddaefff3425e4",2148,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjrWnEf4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["weapon-04aa86c970","32f7614448d7d7ea2fdfa04c571b43b6cc846f9752771d028be37aa3697f5c07","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmmqjnLHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","5dc526eeaa965a6905dc9a988725b048f560163616dbb76def83d4bfa1b234de",2149,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpqFVjsbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["weapon-05b897539c","8d0cf73aaf756c5197e50cb77b47f5fbd9993ebd1f83c5addfedcc0d556362a2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJv6CR6DEmSnXwslYEpV1yOeNL8gMtqhjPdf36","61a73151fc32ca42a3b3ce6e7bdf7d759123d5eb8e4ff53660ca3f1d51351b71",2197,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHLzRHiQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["weapon-0654d8cfa0","1cf8ca49e44a24fdafe172603d37532105a0f25d5c9e058a0261fa5e924fcf58","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSYKrWn3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","98c494868354850c89d98ddf5363ed2eee4e442c8f6a252766c82c6256a6d81a",2216,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJo5NwaCZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["weapon-0f90bd5a8b","886b0581d35c6580b7c4405bc70ca24c84a9b2baab88073e04c11e70abf1f42e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDJ2uQszEwoh0WXMnscL279N8ayVQUCbRzS3p","17e7e7b116aff364f659022ee1e61b40b1acf89ef5e3b2f0b569601f8d07bf4b",1835,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzXhjKXemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["weapon-0fdbd26ff7","fd554e340c946ca574b99ed1865cceade6b886b6db78ef38330ae59e5d9fc69a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAcTaAvpKeUGyX2kj6u45AOQiSa1zYH0mqZo","05511f872070c29d4a6ceacfbbbbc6a61d3d7d6570a7b19af8c0bb576c873667",1868,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGPZaHHRfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["weapon-0fe1bdf369","a87061b18f60a524a4ae6c069262a296845c606a0fe028b2252a2e2230b31fdc","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ56agM2797jl4ubX8xrRqTZasyMp2WA5eLGUP","6f1a25f296f84bf3dab35a33888d0b329e0fccec396f37b95ae1005a5b03435f",1336,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUozjXPILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["weapon-10b100c20d","98b8fb8352fc99cdf6afcad7c48f92f33465061fbe6a29c594ae51c65787c1a1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQUfv84mojJ0EqeDCvBrNmZaXVdY97gSpOWi","03aef4d582708bfd6a29b4448b0deea3fd17ff7f63a83fb47a935bc1ad970237",2147,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYFwFqcOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["weapon-11ab4aca3a","6af4b8d8fd863113a99e4f93174fdf71c136d4f04a05623f9947cf1952640fdf","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMs5i1PtsO4cexqW2RDgkE3zZbNXSFGitmnar","a2dad50b9c8c97520b69edcc3bc5f23b759af682cd385952de1bfabc6973554f",1832,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHnTMvAQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["weapon-13a6399d69","8fdf4b89258961fc27a3f719ba61a5e85a28c7bd0ed74c0a755385316e109786","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7VQ4UaXKPBOUWGyFuM4DlL1v5HNTZhkte0z6","dc98f4c84f49b04859ca014090796fcb151ac3d6def306306b81fe39379e336c",2201,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWHVNw2vszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["weapon-1438531a3c","b2ad091d804eb957dc1323a6a42e28dc019dc0dc5ed5e899352477f1e41935b6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPFhgQXpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","0a03771f93c65d2e9d29bcd4e8ad9110ef01f7eecdbf0acb6bcbee0ce5ef0aa6",2122,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0iB1dmgrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["weapon-152a30c81a","3fd46ee228754fb62e5701d3604a3903e71f8584e57b719204d9a8bc481fb281","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJottF8yZ9MPZpHJ7VliuEWDfATdxhv62SXnm4","591c7dfe342abcaf6ab88a08962aa320fc94067a02972bc2eb8d3ec017ad850b",1338,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJehGbizyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["weapon-155ab1d534","f5d65ad83e7cdaf9825c7bd6096d7eba28f04d65c585483325b94e0d61d8e5c1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeJnW8EyV3OvUJQExAi0bGoIZDF74LqSnHRdp","0b12653edfd3e0100f2e4a1085bbc80a538ac59f4e1bf819d71929925c1e84d8",2177,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ27RqgEnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["weapon-19e748a6b1","965555bbd583dfe05ff3074ebeda230bba53aa0fdda29e55009968e0173bbdb0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAIqYHOoZUC4muiGcQNzjfEndY5y1w20B8hTW","9d1bc59688b3eeef93e7a01f978844897c0c0edfff4280f2399e47c9d2f733b3",1337,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUpJSu8ILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["weapon-19f29f2b1e","16be448cfae2c45db16a0f57653da638e369b24034f30790987f19298f0d8f47","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRMoKxG0udmODoNtpa0FMcwI4k2Eq7nJhyvjl","815daac90f1caeb749bab5052adb5a37c11ee59196007959aa6083bfb8e56dde",2112,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyYI6I8ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["weapon-1a039e72bc","aaac32854ab80264732b6963fb242affdaceee78905ac2db29d5cf618be686b9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJllDBpFrWYxAsuC7ofQn9pM45OD0ERqkdBXJU","c23a1f1c04cecc914b014a759d2d934f0a15ad8f8fb8099c1166cd7d341fc444",1814,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoYS9xYLZ9MPZpHJ7VliuEWDfATdxhv62SXnm"],
  ["weapon-1a6bce0458","db87d77b94c1984b95164d54473513771be03f013cc271382b655764e6a93e25","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAAIaJmpKeUGyX2kj6u45AOQiSa1zYH0mqZo","4c2ec578319c9e6d6a23495f55b5fb33261b34ebd2ed3b07ef3b43ab1cba5c10",2204,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnvnE8TmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["weapon-1be1360e10","179fe8f4073e415070a03968e58a581a9ee7df0722cdf53c4def0c66e4627645","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8BnqQ2bkkp45TvAnoIBa0rtCf1lbyXYjVKQ2","dd88af842ecd4d46ca1ab5b8093d8d96348b8e0559af908cbf29a2152ece514e",2191,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmVzAVLHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["weapon-1d6a7aed49","8d950a6b53fbeefd91d3272338e35aead73dad7fe41339c3d38dde6388e519ad","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSFacn13jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","bd962bc10c38300d3c89268897f0f0ed7a5113eda8ac5dac105a6a14813ce976",1836,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVTN5m8F2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["weapon-1d7f7c87e0","bd699587951740dfb14e9fcc0c4cc0485d8af05ff73a9b6b34af34deea41d268","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIHJOSoxfOewksxBoS1HQCihpL7c42Ky9uUFv","b65ace6fe8932aaec81bc203a24f477cced94c6bbb2924b91373d23da28035d6",2174,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ514j33797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["weapon-1dd2fd7eaf","dcb0c51327abef4e6be1ad4ab3e579d46aafcce5d17011ceb3a998b1f87a1cd7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJW7WXUevszvj71yaSYC0MDOmbko5q9JAGuLHf","116e9952e32d8c0ca9d319080165b173070ec838885e0302de6a6726bdb5863e",2122,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCYeJYh26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["weapon-21074fa26b","78046a7d69c612ba1c9b59d500ef251bf5115be67eef5bdec54a5e69bb0b3ce4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSk87A1V3jWrEB7TyZlmpoAxMK5Qi16kNPVJu","aa1d5b1e8544ad30a85784c2b9544cd1f738c0d441de20aa2f31e2615f10b206",2222,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCtfefm26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["weapon-231bd90b8d","158a327b955351ba8695b3a43978df6925122862e9339c15cf4f9851d05874f7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJU4lxorILCIhwPniJ69VxpvAbTDWkOyGzS8rM","3515e66d3886bf96700b3d6335560fde36faeb966c6b86a2dae68d0e85d696d5",2123,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPqVCcopKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["weapon-238522d642","358a48ecf33eaf9a05bda547a24ef913704a351a73e5dda1dab8f1184857e023","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnIW8clmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","d8198e9a338dc444b5818a1b51ee9bc59711cd012560a52bf33b5207b658903a",2131,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpxwFlJbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["weapon-23c2af7226","7d95913c19b4b32efd68856035529bc668f5afc8cdd51fa53fea0fde25de3a04","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3mU5GW8pYHJX5rdkUTfOKtvu2eGIELmSWqBx","89aed83ac21de48ed3a7c47decffc8f7b21d078bee8b61a1a0259f508baeed0b",2115,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtowYcLUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["weapon-25968f1665","a801209f99be14d4d893e3198cce1db9292882710e8af3bb29ae279d7576665e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQl073tjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","9c78a3e26f02d74e45a1cf09e3f50d77846088d91d82af0b3d224fef3ffce458",2205,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnAnwXFmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["weapon-259a9af307","16cfe7c311d65701203b581fd8d394eb84b491e0066ac04d30c9f227b06f99d8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1vfKZY6bo95WClq4K0wxZUmJcvThgdVenO3P","615e75083a5dba4180f4c24c08193c36d5f9cd478b02db0333e2bf2ead09dc09",1342,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1AkL2k6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["weapon-2605b06a8c","8ee63bb9d4cee466467b93926f4306dfea2515867641c831295af78978a9bc25","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnsOCr1mojJ0EqeDCvBrNmZaXVdY97gSpOWiA","84ed1206dc2483f4f6e8293f97a439cbf5e9bd4757f577fa206b43b6789e1ab4",2168,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJecFbhoyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["weapon-261c379eef","e17a1600fbb66005e8d09f01da47acd5aa9af94b53c10b38e02f223f871e97c2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhPyhGFMfUBdnwAX5LTajlNc4mrgzi0RJtqpM","df21ba6862cafb6584de2a446aac94a17a0f7f67b91b5b54ccc4ba623c382ab3",2158,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyGzHjGukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["weapon-26f6941f91","9244447c140ade07691366994a2614a96a2588990aec6e52f8764d45cfe1773a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSNiLWa3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","95cf06e174cecb8b72017c2469d99e602d966651c8b8c4d671a34e5042403b7d",2198,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUasbl4ILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["weapon-298510a972","2de1f8c1c688945e857de0076a803763f4860fef5455b0ffadca17e099d0e331","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz8UXbqemvaQu94EYJs8HpxVzofny6iPtbgCZ","e1745ea045595808caca917b1e9650994278c3b0077e5d6e8302b1e6149a9dc1",2167,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQZE2vUjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["weapon-2a548be373","e4b96e7d30bc7d6fce4e0188559856f22e4c0ea0f74dc687afc29bf31679a15c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnRfRBUmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","73e7f75286140491f249c473853e7ec2162ed6c553758a0bf6c0f92aa966a5b7",1340,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyrgXVFukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["weapon-2d1839a3a7","fea494684119dccdf70e66ab14959d20b788c53b94f0636f44d5b21168a663e1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJo6z3O0Z9MPZpHJ7VliuEWDfATdxhv62SXnm4","a78e85b48ca150d807d05187e3a501aac0014cb37477bdcde261578087437c09",2168,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJX3zcemqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["weapon-2f6f9161c3","f54ccc6b74275366f872d50d23411c94f669bb4661c791564f190e3faa43c15e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJU0EXYPILCIhwPniJ69VxpvAbTDWkOyGzS8rM","1da1bb754cf3de419e0b4d31cdced07ef82b9f29588832ae43ceffe1416b2005",1973,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVRDNV6eF2veAXohUuE59nTQHRJIYjtiG18aF"],
  ["weapon-30238946e2","e8bdb01ab7826319090264bbb034b5d78aba315f6971f0483fd24c289a1b2d92","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnh4MFZmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","fd52219b7f9526d1d657bf6dc27379fdd25d767b0f2c77fd8cfa3ad69e49d539",2054,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIOCVD3xfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["weapon-30658113a6","35ad755f162046f2715102ad8856ba00b3354f378dcec474cad5336a004230d3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmyyfnOHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","0c73ca59d514bf0c0cf462e724dd0ded083f38a7ee418500aad0fb6314eda3b3",1333,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmj4AxO8HE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["weapon-31e37a56b2","4eb517ac25b86d4c15318b6b374847e44ce35d1e293096dfbd59216067746828","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJau0cBMYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk","b20157a171f50744ac8f5eb2cb93b650937c698412cab21aa87073463c3b528e",2199,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbzBCzIAtYUndMi56GkX19q0A4PzyeIloBrEa"],
  ["weapon-31f378ce37","2ac930487994f60ee483afd2fcb37500ced71f7b06ed82afd150c410eb851302","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpxNrLnbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","8fa109a546c379dff1c37f6aeea7425aad5224a9571591aff7013d943566f4bc",2144,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJr18XMohuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["weapon-33cceccb1d","4d6506fe8ae0859e466761865781ad14750d5e4570a8e2d9b7a488f6ef81ad98","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJErHiAGLfKL5D7TAFe29bymSaPCIQ846MdzGg","7d8f0eb38e3768599ca2f28c5d6eab040c7111a16e6a7caf8b0a9178d21ca3ac",1815,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYEWW69OMAlNnPZ41ev6fCGcFK3hmjX9I8W7d"],
  ["weapon-33f7090200","f90562fe7766dad13c60911596be05b087e65f6093c0c333fada0697efecbb1c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxGKUUkWZsq9k0Von5rUfP6OgQ2TyptCKHS4u","632bb97b1c47d0c0371aeeb11ad91ea639f8d41e9ae19129b6d0a19a88d08eb0",2108,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQM7kFQjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["weapon-357b3af0f8","0e6b5ee0865ea4c41a94fb5c9b61fc32575153b4ffb0154f37c6b7a659b0a603","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYlczqwOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d","7b584c2d7e659d93e5f4ef407fe9a1d0edd8cd633ad3dd1ab5a0cb20ada1cd28",2193,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJr2moMohuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["weapon-391167bf48","81b2dde7e9082965a616cf789f36a8675c76408b3d704090cd8bc8af949a9914","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOGGJG1pVHevxIThUauQkGJEBY3D2cPqy8f5s","132f17baf708794fde52230cce44e48fe99290d3b27d729e074ef789faa16177",2167,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3tPVXy8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["weapon-3af8d073ed","fd2a44617aeb02c6bf09640a3844f19e0d83f57313b850c6390872fe8590133f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxxRMP7WZsq9k0Von5rUfP6OgQ2TyptCKHS4u","dbe43422bcd11eebbaaac5b360f97726631a395b8d29279c15135b8da7807a5c",2205,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5xo2gz797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["weapon-3b8c62a025","300b51ac36f597452a97702a6768f0bd946171eb8bb8862060f5adda73b5d5d8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgH7wS4cU9cpECTimBdjaqbNn7vQsxGR1wLk4","17c383ca23b70edf51aed473c1ecbbd1953f85c71d1144e5c8c1e76c1a9535d1",1347,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgmjbErcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["weapon-3c55b3aa1e","2b66fece72d032c54206ce37a9d197675826299ecbe4f9657a4dad92b0428b8b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYFfxtkOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d","28fd901a14a92ea361c183da2cf239d2ae3d6153655c69a8faaa6c1122944bd9",2156,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJm0omhNHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["weapon-3e41df8aaf","4c84aef5c81dc574084bc536295e7dc93f630bfb60b71ab079c748ad392ae8fc","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpoFodUsbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75","c2e4f25d8e67fd7e29c2f66e4efc68950b3802d173874ba9a4cb2c0bef2c1812",2151,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOuqUaoVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["weapon-40a790c996","31c174e8985f0d8c58c1d62449b23862d6c07e7e95303f16ca9212122c67f4a2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqGc9esdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn","6289a1f34309394730774f6de083e03ea0176f5670c77b351100b4e18de10fd4",2203,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFHuL3cG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["weapon-40da276bfe","f48ca0c34142b3e35a3745a06188fda6221c81b090110eb63c35a52f65089114","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJb9l39RAtYUndMi56GkX19q0A4PzyeIloBrEa","3761030d8c0d152213b661e7544a91f888d58b08f012adc1a87b7b010c2090c2",2044,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJp4oQJ7bKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
  ["weapon-40ec7b46bc","2b69e95a7d31f0a50bd4184687d1ae56bc970fced2bf9e3d1f6cbafafcf28b60","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0B6pYjgrYldRWJcD6vE10SjNsXHeA9pVMfQi","5338f8682242ec6dc7115ea10e10b9229cb18cec1cf75c4b238b2158f89330a6",2165,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeH9SqHyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["weapon-41d602d2a5","9f3b07179e482bc397aa14a39a6ef8a5971c023fe422bf01328b94acb72409a0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrW1jOlhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx","9230d64a8318577427923736e7d242ba9fe1a9b3d9832cad96fa2291a2635428",2205,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrKV7WbhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["weapon-428138924b","0d7ab62793cf2fdea174335f0dc28daa3e1c0ccc60dc937b5ada1e93a60363f4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuHpkg9emvaQu94EYJs8HpxVzofny6iPtbgC","62520a6e80dad477e6d9a5d95dd5b51d8c72155938319421a5a82bd5ea8e3610",2019,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGrsIpmRfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["weapon-461d763146","83334b5b78caa6a98c9d7ad5ac70072fe0ceb6f36d737d02b873f92344f847e1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF6WxCXG2iOewJtjGzvNcmEX3TBnoSfMDZPH4","346aebdaab45176ba7a6f6ace14dedc98d42c6b5f07f668b41847bdad07f351e",1996,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCobbb526OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["weapon-4afe46d561","074ba6f1e4e8ad44e60dba6a94c109254e8021537d53c6720622c36645ab9f47","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGubYlZRfoVrha0LP4mAS5KM7wtiZbUNXJxdC","97063d9a33d8888e7a59964da7fc4970f50fe335f85e15b00751b59dd867aa9f",1314,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCRxJKp26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["weapon-4d6d745749","51e5bfe88d3b3a26f79ff4d449c0df22907325c2d5f7698d51e13cf9ce30c47e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwAy2emT2j854CWbaITZyegfXimvd7s16cO0h","e18ab1a14926c4e87537aa1c18ce8a72ac5df77121aa4fbfd8e16cb228aec515",2093,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaltvJXYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["weapon-4d8e86fcff","bfdc5f939826302dae74032d918a560f1fd4af167ed887be792c212331c56771","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJm9eg7cHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","062a0233a2c43cbca5485f280307501ddacca0962ca1f7af73ba1df5d66df466",1342,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3RPaMU8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["weapon-4f7a2fa639","ca047d009cc543f35907819b6f8454cabc52b72b6db1848c3a3383fe0dc6315c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmqw8QaHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","5b3a7e1a4a9b66538cbb1734a4e2bc94b01de4c29d071af857fa23e47f4cffcf",2154,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXhmho2qIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["weapon-51cba1607b","c415b74b73a15f42226a48fa2d8b926894933d864a2fd8804210edacdf8582f3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRZi7TV0udmODoNtpa0FMcwI4k2Eq7nJhyvjl","0394ae4aad2c6ade0d40cee06b1082047fb163c9c9b0a0f6544c97ec1f239c58",2201,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8XlDXskkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["weapon-52a42dbdb3","a21110923a67d88ab1eb9decbab5d533b873f84525ec00f0428ab520777a889b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpokGTwZbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75","07579d4faa63f4909fe3925a71a03fdd401439bd69ce98536e3f3fb855f88968",2166,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOSwhRBVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["weapon-5319fa5c72","fe3d1093af4737140e64b5d94754eaadeddf4ecc8e1549832412379cc1c4b02c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc893JYCSnxBpQqGNDcTHbLmYz8uXAl3oa54t","e6013be7a5c81ac5f6538349ac47dc823bb7742a7f53647bc68d7f1dda2f6495",1827,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPCUOYqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["weapon-5563056057","dab47b7fba8fd95b073c547cff68e8c880c5fe03886267f03351bbe998b51804","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCm7vQF26OYrIJuNP1pvSyz29edFtKbngjRcA","55ba42254fbe5f0859efe80333c0792e1b28c35bbc17ff4d9eb47bff8aa4eec5",2151,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8HD0Xgkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["weapon-568f633c8c","da577c34012ebec09a0118267ecc0ad582b4bd7326490bcdaf6edb959f70d0a4","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHDCGhzQvYURJhgs76VZtf9wxpMa13Cq0iOnr","23f29608baebfbc8684245ccf16d13b7e3a8050baa027f222afee520464bd893",1320,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnOhjQOmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["weapon-59ac3570bb","f9da86a56f090e12a165b8e280fca92dd85479688b47bed3b8cb24266495d7cc","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHPKpWhQvYURJhgs76VZtf9wxpMa13Cq0iOnr","c4140ec6bb72dacaf6bfa99d3c82b94f49400fbc70023fd5a21e2a6408f72438",2132,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxkJchAWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["weapon-5c595c87be","739a62d7c917f4791649d838d60d407abe0ce331b6e345d83ab59413fd8bcc6f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjKdWmi4XzPI8f1v96qBot0Q3wsUp2nxu7SMb","f79acbcbc19a739999062c69991a14d7edf343bcb79e976c05442f5a32d01081",1820,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTfwze35IU29dZYJPoOKSh5vmlqatMub3EigH"],
  ["weapon-5de4b3cbf0","f83f4c59aae31a846fd94460c38c020a7bafbbdc805873eaefef24cb7449ccde","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyhx2WUukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp","5650af062c70e3aa88b16be80ae4c757f0ceb42cc7561fa155f5b70630370073",1817,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCxYn8Y26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["weapon-5e112aa62f","4fb5fa333f19a78380a9e4d69c4cb148a92bf453168c2fcde0c1719238f1e128","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2w6rKCnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","3a0ab76957f7a55c54406abecd42bda9702aa493da1416447933bb5cde8155d1",1989,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1iwRR16bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["weapon-5ef22bef94","84830f7282a85fa27e2656fd8474c3268c97baac1cc5ca629c30b4cc705a3c74","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVKdulCF2veAXohUuE59nTQHRJIYjtiG18aF4","5dc692227c4863237d560153aa588b71bb87b1854039d328eb7dbe1975fd9c33",2181,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZyC8HwaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["weapon-6281afb599","ea89c471d393ba44fbaefe84a5285566708974fc96a4da5341fbc203e57b405b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGKFwkcRfoVrha0LP4mAS5KM7wtiZbUNXJxdC","e809f0294c6fcc1931d02932b96b36c95ce090691785aecac4df6b3057dc13b4",2197,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXGpuHYqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv"],
  ["weapon-6289a6d21c","6a7971ad594e70270a0a89a4df0c5ae4da8140da6913639ada7391f1039e5146","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQB3OSmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","3b2e8f7e0a0bd3200839344dbb7cbe13f7a676fd760fbb0e81b4bb20adc3bb87",2152,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQezzUPjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["weapon-63131f3e44","60d04d14534608a22d7179b73f288cb3ccaecc1f83fc5793ad8ea5fce4c98f8a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuK654GCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","23c103109ba5982949a936d1ad2c2e5c3f5327d2bfcbc89b71f70c26c5263639",1336,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxfZ6siWZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["weapon-64492797f1","644de6329058bdec59f773369017347ec3c4e3e99a72b511c56057d768819685","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRyLNFb0udmODoNtpa0FMcwI4k2Eq7nJhyvjl","d77145a193d657f8fb65e702760e5adf22e47c69f41224b41570cad5b9929b7f",2200,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMLWF1NrWYxAsuC7ofQn9pM45OD0ERqkdBXJ"],
  ["weapon-65ad92dcbb","97eae4476298ca1bc91c6fb7735743cc8850f9ee4d95477f109eba5537b16f66","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuTbdX3CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","193e52965ce16c23db5d4887d22e7b986947c38757114430641e07f0ad735b92",2109,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCWlcgf26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["weapon-6cfdae5fb9","6b3eb8e397db8242e85c04ced38e2119ddaef802c4bfda107e46a6138a1d8582","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmIUEyZHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","9970ba739e3cb7782eefc79825868f9bd12ce1a142e05c2b1fcd7a515ab5c34d",2193,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2hh1dmukVH2MI5Lo4ehEfAXvZdcmtWqPg7r"],
  ["weapon-6d37b7d4bc","b830861b525f406bb52d61f2a89fde82f7eedfb32b10752e1650c4c3c6154b15","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTXbnivj5IU29dZYJPoOKSh5vmlqatMub3Eig","ff2d83e6e9d0f088d6cb60996b608f545f2b178c6c0cb9419215bab006dbdd32",1337,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZpBSjcaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["weapon-6d9ea7a1c5","96caf3b29285d33302d129784a484fbaccab25570ca295d4d53af400c2172538","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJG7yMwvRfoVrha0LP4mAS5KM7wtiZbUNXJxdC","31a0b0895c7cbeefa807cc6be2d62c7cb7945408791ff210f7a0ef435ebd324c",1337,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhyw8IbMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["weapon-6e90abe893","6192d113aef023f0d7287bd33e4f2a9348fe5da2bb2ffec5dde3164a97a49735","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJW0lETzvszvj71yaSYC0MDOmbko5q9JAGuLHf","1187bb419ecb6c5664c1a8fa66e6a1828595b00d9f9efd5fa781e00c277b02dc",1197,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhKhvyFMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
  ["weapon-7299c3aed2","005796a3736f447c3dd5394d6dc4734917952486952a7087bd2a1e42cae1ea7b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJm3CZVUHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","b6e75e8e39b77b39b395020073a7e15bd970785bcbd2d37362f2efd638f52322",2197,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZOV6yAyaYQrBIUTu69nkMxWmS4ah0O7LVCp8"],
  ["weapon-72f7213338","b3cf4c55c735fc7dffd6512191a3321f2f9cc7c71a907f8f4104d9331fc02373","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJq59lKfdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn","60ad0eabd5cfbf3cba497535a5613d2d12d9c089cd01789224f2083e450aa960",2202,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgrgAFHcU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["weapon-73cf6ff0f6","f53da179a2d9263ed2e63ff62e7df716b71c0c304b15d95bfcbd00e3afbad5c5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDYIg3IzEwoh0WXMnscL279N8ayVQUCbRzS3p","c8e12c44de33b8ebd7cb24c182f04502c5ff941b7118de16c257f92dcc90f121",1336,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIeGc8yxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["weapon-75c6b6bdeb","4cf6d2305d2207bded17576761a3696fb7ee444580f16b8a4043f29ed5a85732","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIdpsu9xfOewksxBoS1HQCihpL7c42Ky9uUFv","f666fabb01d09032cbce5ac8a99baa252014b4536b5bf86e72c38ff5c8870294",2125,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJehtXtJyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  ["weapon-767038112b","501a956609da445aa25767146e017d4d7d3f93a071daa7ff0956f141c923dbb0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCt9SAu26OYrIJuNP1pvSyz29edFtKbngjRcA","69e965b0e73c8e8e1ead78b1c91e9cf718bd712aa90c738e22e666608bd67546",1338,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJA9ivlJoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["weapon-783b24194f","7ce84ac1d5fd31a011e6f5130ff94db35d321f679d61fb428a693136a67cea85","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJud4wG1CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","d69dbda3c1e930dbb483f3ff8cb86a36c45939cf604e289870b67cf97eb77014",2201,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPJouWhpKeUGyX2kj6u45AOQiSa1zYH0mqZoc"],
  ["weapon-78650ab519","635cad994378efb605d95bc4939988517791eb562bffc316936d03bf9bed752b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIgFM5ixfOewksxBoS1HQCihpL7c42Ky9uUFv","e3edc75c43fb1078eeb454c48fd51b70bab6d58a12caea291100a08fd29e4e16",2143,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzulfJEZemvaQu94EYJs8HpxVzofny6iPtbgC"],
  ["weapon-7b5aa179f4","8c03fa0ddc5557192bb7d8429db8e8428011f1b8f64fdecb5e7b56feedd3997f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSWfOfT3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","375f91e4eebeba36e4206501790180c4c866de2d3507cc8819ba2495255c9004",2148,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH4hdjb1QvYURJhgs76VZtf9wxpMa13Cq0iOn"],
  ["weapon-7b8f53b223","807cd746b202bc52cd960ed71344c9dbffa08a1dbbbe856b29148b2eb413a478","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ05h0IjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","be36aa1446ca70d92035aef6bbb3dd6c01ca5bf9bb868c990ea891cf92443d32",2180,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjy7ijh4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["weapon-7bbbee3f17","e274046cd056e833fba6c60e8f8c9a0bb2420c50c3ce19af90986b9db1d87e84","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qGdvcM797jl4ubX8xrRqTZasyMp2WA5eLGU","72a7920067d54893d537911c1057b5f315b704692b838f4049bb0eed42039cf3",2179,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJo7XDDBZ9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["weapon-7be274d9e5","e82d441680b0af943aeaa7b0082af5be6f7a8dab57699c4057da4d80878b786b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmxuVW626OYrIJuNP1pvSyz29edFtKbngjRc","0d13dfe8ca75b79ba949b3bf69c44a70a35f22e5403c089f27665770e6165e3d",2131,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw7pOjh6T2j854CWbaITZyegfXimvd7s16cO0"],
  ["weapon-7e5bc811ea","3287352851fb846360ef8f93a95c54192188a157a041c31d61a8b6a2bf94e1c3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjKkX9HE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","9eeb803e187600edcd8e3019d5f8a7009ddec46bd32ec968906a0a4899941e3c",1335,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGgepCXZRfoVrha0LP4mAS5KM7wtiZbUNXJxd"],
  ["weapon-7eca08dd8e","6c3e741f114176b6df71fc2f652d1b5df6b78e29ec94fe32fb9f828159c4fd98","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvfiTopOEmSnXwslYEpV1yOeNL8gMtqhjPdf3","a5fc16fedf9e0472bd0dd8eab4821738b254cbba8d5df23378eb20e945e09429",1332,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0sJHQegrYldRWJcD6vE10SjNsXHeA9pVMfQi"],
  ["weapon-82f95b7fd4","2990601d11e6f875ec14f7cdf5a1c6a037a3e7228b8919e1d107935e51cf4031","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlsCbm4jhzBPya1rwfCIqOTU0cV5xgsMeo3u","e75ecfdf50a09fe0c711e77c035344201423f9e096bf867654ca0ffb2e06cf84",2132,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFHMKrgG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["weapon-830a2500c0","45d3bc1946958ca52a45a3e89a7fc544df7aa51aedf834009003852c2972a2ac","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqtDUiHdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn","8274350c68020934f5ac9281683ac676027ffa84a9a244e11d2e7bb2121ce242",1340,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjgchXv4XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["weapon-833ba20093","01b8ac04dc26c05cff432c4ebd22522a7dbbc09d772ca602671856d6ea05584e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGgyI6ivRfoVrha0LP4mAS5KM7wtiZbUNXJxd","26954fa3a581a145aa09496c215f345d362abdf8241c090a3854fb621b4f532d",2122,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtcAT7tUYJDfpFXWm3nrcPluEtIZqyLkaSV1j"],
  ["weapon-854408c0d7","64a5cbe4ff8f61e1719aaa15858a62c1405206629be54b527cfba58909a83861","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRofB4D0udmODoNtpa0FMcwI4k2Eq7nJhyvjl","bff4bf48087a76deb04ccb879b12c1e1913f5cc28aeaad616957681585f11b93",2067,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ35NWRx8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["weapon-8583421328","90dc2161164973dc82e664767c5fd5f3b0b4ec077c3d404ac3b75cfb65ff61b9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTXOKjBG5IU29dZYJPoOKSh5vmlqatMub3Eig","bb6cf67c0a158baaaf84a5731b0b40f0c8bca53a3809096702746ed8063df913",2177,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrafEVnhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
  ["weapon-865acbedec","62165a59edc77a7ed92f2fce96e3ff4f5d89c583b53a2645c1e5dc01f908e000","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZTKRtmaYQrBIUTu69nkMxWmS4ah0O7LVCp8b","ea9de2dcf7734d8a8a9496c44f818ec262567cfea2af85161b60ecb9a80b81b4",1344,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7dF9ku5XKPBOUWGyFuM4DlL1v5HNTZhkte0z"],
  ["weapon-8669450b5e","29ed821327fec7919673254282cddb23589205d5724c84d30f7cba79a0b14659","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qpPoiV797jl4ubX8xrRqTZasyMp2WA5eLGU","f21d62c0d7a6e336e6f2fcd5baa26675a2fc276c0a4c10a537eaf4baf958d817",1310,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2hS1FLukVH2MI5Lo4ehEfAXvZdcmtWqPg7r"],
  ["weapon-869a452748","d6698c094cb6978638bd53262ce4631fe412821712b55d37d48632e9cf899f87","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPZOON5pKeUGyX2kj6u45AOQiSa1zYH0mqZoc","e8264d7148dac4025bdeb15976a075e2a7150af2a34a10bd3bfbb055e1eb1f24",2188,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmCWXY26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["weapon-897c76b812","fb11acd3a1cd4b09200dde3407247fe2a37a629007b3f0ad09ebce75789ef1fa","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzARwuhemvaQu94EYJs8HpxVzofny6iPtbgCZ","70fc851ea2683ecc7256bfe5f07d2d80317443aa6d9ef4c6daa08d1a15022fad",2166,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjtEpv34XzPI8f1v96qBot0Q3wsUp2nxu7SMb"],
  ["weapon-8cb7a10c40","53fcde38a5f8a1e430aa13a8eb9784c8d237d8b2b5939a159dd2ac7744eb3052","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnbAulamojJ0EqeDCvBrNmZaXVdY97gSpOWiA","a78e306072f5376162df2d2a4bfecdd0c7e7428a53b50a72a91289e1887eadd0",2168,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2Pwx0rnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["weapon-8ea35b9680","7305b400951c30b80d6731d5c2f4332262e9239b8e2f6b5a24d979d22ebb0a69","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy7zFeMukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp","7a261070380dc7eb885e4aaea3e9d23973ffd5e39e98e61af9a9dfa909f640e6",2130,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2b1SiRnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["weapon-958daf705f","e71414345e12cf91dffd6588f34de52bb5b5b30fc4a817550f57ef704789dd84","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJShsI2V3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","e9e44e7fd301c3782e3632a27202a65b656a74de465d6a50fa98d0c672b529d2",2005,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3BXJQt8pYHJX5rdkUTfOKtvu2eGIELmSWqBx"],
  ["weapon-96316a961e","54cf29772a5190c89642ea1bf96c6286a2ca4934d2ec6edafa9c6732d8c04ec1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4xTCaFlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3","742fffddee3edb285b9ea00517a9f15740b193ba0ab24b3f60923d23020bf93a",2225,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuRnZ25CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["weapon-981cde131b","ed6d6e7c3cf359f58f596a2912711f1e8c96ba32e841dd46d5a112cd19bf0c30","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpBpWUsbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","2d7d68397e7cb3f332b12a63494304ca28fa848317dc604354a0be09b822cb2a",1342,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQTfE1cjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["weapon-9b2d96316c","655fe1a4afed7a0747e09bfdeed8d51ba351ccb65252d58fac99dc33dd4efdda","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWLJz4KSvszvj71yaSYC0MDOmbko5q9JAGuLH","a373b12491f480051c7abddc38ac5540ebba1a064a030b77226b505f15e6bde1",2176,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwYN3zaT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["weapon-9c6421709a","ba8fb5ef0a0f2fd0bec68f1b0d42e9d53bd14d7cebeb36eecbb952f037d4d07f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJemukovyV3OvUJQExAi0bGoIZDF74LqSnHRdp","c3f458ad3a91d1e1b53d2253e9d54ceaa0dfb9dbe33926a5da70eb8b62fd5f85",2007,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhU7iXzjMfUBdnwAX5LTajlNc4mrgzi0RJtqp"],
  ["weapon-9cf3d63887","3a1fa8f893ece41d0f87f05e833c352fb72cfc88f712e8277173d65badcfa3e1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuextSACyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","e2434dad8bc1769a4657be6223c187a5e4349854902724fe49516596ecbc6233",2197,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJO5jnq3VHevxIThUauQkGJEBY3D2cPqy8f5sp"],
  ["weapon-9e3394c8c1","5cb4d3d58d959a6fa0ef56428eb33758fa7e70062f2d6a77d25d6deac6277d1e","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2fKYFinMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","6786e775ff2351d08a7952ff44170daec42d28185bc968ab95fe18a15fa71420",2003,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUWwWDZJILCIhwPniJ69VxpvAbTDWkOyGzS8r"],
  ["weapon-9e3e47e28c","7aaecd4f0eac741156d67da169e4ec2ed60764d80e5f5cef357f8fd523dcd2dc","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpoocARHbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75","4b0e4e43601752fef49fb46af942b31589bbed26e538906e0c16dd89d4614190",2213,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZO3QVVTaYQrBIUTu69nkMxWmS4ah0O7LVCp8"],
  ["weapon-a23d4daebe","db36169766dad66c4e381eecb66f0d3cfbaadcaadd54469783192d3462db226c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJATmRVpoZUC4muiGcQNzjfEndY5y1w20B8hTW","f4e20696b3d5e9536c903799fa8a22be41cdf2b821c459e063811e34d279c519",1337,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZRI47yaYQrBIUTu69nkMxWmS4ah0O7LVCp8b"],
  ["weapon-a294740338","7033d53f2476cffc0313625b9a31ad699b92ecf92dd10f6451d4b600e3810d1a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOGzSDE6VHevxIThUauQkGJEBY3D2cPqy8f5s","bf433efc95a583ef895cd01bc11b252b4536e095156485f3596bb5b3c312383e",2175,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzutZ3N2emvaQu94EYJs8HpxVzofny6iPtbgC"],
  ["weapon-a40f5c2bc7","c705ddc8f87658636e494b61a055d68263ea7284a726282ff53b1d802620d481","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoYRKceUZ9MPZpHJ7VliuEWDfATdxhv62SXnm","d09b14b936dc271804bbd86f0d02f6b755cdcceefbea5d8f790354ff10a4336c",2097,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWQ30w3vszvj71yaSYC0MDOmbko5q9JAGuLHf"],
  ["weapon-a49f91976c","0f84114ac192d7b097f9a244a6a050697dba204fec15faecc9f13a55130a43fd","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzMhO9MemvaQu94EYJs8HpxVzofny6iPtbgCZ","72964030953cdb281062fc02133b233923431242be5f276bc648013ebe57bd25",1335,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw4zFm6T2j854CWbaITZyegfXimvd7s16cO0h"],
  ["weapon-a4f0971ecb","87d178b475dac54cc236d2ced10b26a7ccf152461520d54f02bbbf33ba851c0c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu9OyitCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","789becc057c89156ec03966c12ea11a8f0558073a415e7e657321a8a4be7426d",1816,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunMPcDUCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8"],
  ["weapon-a670e335de","12d822968552037a0810ed0bbac04933c111d578c7c843bfc9bc7f0baf2aae30","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTSGXTA5IU29dZYJPoOKSh5vmlqatMub3EigH","71fb477887cd7858cca95886d679f6a95ac3201cbfa2e9d1d39e44246c778365",2200,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ78wK5WXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["weapon-a6aadf0a2f","b8508c73c239e7da1c4a8f31eeae61b08b9d08f19df4d9b8df65d5ba9c403ae7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQZF3DhjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","3fb1eb6bb571bd95a167926aa01f1c3df9905d3877973dd9d11ec2557075ada3",1998,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJv1XQWNEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["weapon-a7cf2d65a1","a18895556566cde505b7d30839303ecd0e18f6ba9deac6e10334afd8cf42aa99","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzutS9pEemvaQu94EYJs8HpxVzofny6iPtbgC","1f2aa4597deb17dcf7b696a0a57b4d8fc12ca9e9a137a86a33b39ab6dad77120",1336,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaPgVRaYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["weapon-a9fecf58ec","e3c7cc8b24b9a7e30c6985948a87f356ec2561a163c8b56def46da82a438d577","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2yAFrKnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","f7882d525718fdd1244b4b385ae68225a9e705eb99b50fadc16769f17b2fbf8f",1780,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnwSfxgmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["weapon-ab0b3f2ed0","d46c8089677c45a62da95e178c0db221b380862f0336150d77f2a97014e5d875","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDsdD5xzEwoh0WXMnscL279N8ayVQUCbRzS3p","f59426a5cf6f400abecad9b6eda7cde1d28d789752b8d52a3df14dd720535c39",2195,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSyCQk73jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["weapon-ada3546fa5","d9939e3ce3b0540e31c94d48333b13c2a167bb558f3c24016a6710b226fccdbe","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlMXhZCjhzBPya1rwfCIqOTU0cV5xgsMeo3u","962d0c0ca6a63ea1eb11198781a857dc814cac32a51be1de96b7d33a90f52142",2156,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmfUG3DHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["weapon-adc49727bc","181561e4f940d147b76eaefc423954f317d9d4e989953c4137a1d1c5114f3524","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhPs0L4MfUBdnwAX5LTajlNc4mrgzi0RJtqpM","b34fdc5422f51c1b86ba982ef111126ffd6d19fed6b28d25cfec00c3d7a23f31",2181,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ22P55LnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["weapon-afe0596d8c","ec63b3e0289e42863f779091f46702ed9f6cc4c8dbeccd4a00119ffb14320aac","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRvsTzP0udmODoNtpa0FMcwI4k2Eq7nJhyvjl","b2ba18c6ff2eaa984f16c4d0ddc3d11ac1df14ff9de47f0dc423f60afdb81235",2221,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvSfutNEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["weapon-b109391619","bcb5da15a7cc4d024a32cdcb0ece8d9c3bb066c9c069dcd154440e84bfff877f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIFny8ixfOewksxBoS1HQCihpL7c42Ky9uUFv","c36a0d672e8cf72ee756cf25c36afca62758afaf432bc30332da39a68406d533",2174,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwDw0aQT2j854CWbaITZyegfXimvd7s16cO0h"],
  ["weapon-b2270818cd","db33cd3eb50cabb00da71a532a36d5e5b01bb66e48cd3ce5a7352277c190d3f2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuGrj2sCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","bc25d43aba4a807e6eb30bc65871592b5476396fd4912376f8e704599cd8c491",2165,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUSvUz2ILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["weapon-b3c0242269","d751b7bdf1e86c74a4d1c88ef7198500153d0dc0454d82dd9ff224e63927deff","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxPPJ6UWZsq9k0Von5rUfP6OgQ2TyptCKHS4u","4c0284e0ac14db36a14c82b2836d465b6bdcaae14717d98676bfe5708dd8c8a1",2152,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ39yAFx28pYHJX5rdkUTfOKtvu2eGIELmSWqB"],
  ["weapon-b86b0808c8","8dc816110722cd13fd60f9c019535727e810d5eef8fa7f6d692d418a2881c878","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYFV4GNNOMAlNnPZ41ev6fCGcFK3hmjX9I8W7","e7f976e264ac4f0fcecbd9300aaa2b30a44f2a053b6dcdff106356f521630d7e",1332,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCe1D5C26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["weapon-ba38dbc39f","cba2e1ee93486ce97d6c3207d764f33433990aa93777e96bedb86e75452bfaa8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbl69aDAtYUndMi56GkX19q0A4PzyeIloBrEa","412ce6c9d3156d62f13f4d0c8ca87de0ba6c15a4e8756cb9e3c64198cea76438",2200,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmIrUGkHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap"],
  ["weapon-bee5fff148","79753c24f3935157aac9bb0f1ed2a55efeb54c508c163efa403641aa102fb536","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmG7rRWHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","f32efe7a79547ea1b62ab7a7140cac36b570884676db718f663c4d560ea9d875",2187,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH4EwXdbQvYURJhgs76VZtf9wxpMa13Cq0iOn"],
  ["weapon-bf11ede83a","66fdd1dc38af9fd2205c9a8c0823147b0473c700b747632374f23bc8118f3fb3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhoafAyMfUBdnwAX5LTajlNc4mrgzi0RJtqpM","6efca3de9a6d712b0b906f751f7b9049c0d2058ab83fa9f43ec58d0937cbb500",2168,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvZthltEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["weapon-bf217656c5","a06448233666dd5d7f0f710163dfac8abc4aa1c2e982199c4a2973c4d341e03d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJScVSSo3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","ac53a4f0d7a4d47fb61eb4147a156fa199fd6809b9a561d5c3ed0151c52f64fb",1967,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJR96yK10udmODoNtpa0FMcwI4k2Eq7nJhyvjl"],
  ["weapon-bf3dbbe62d","116a81d17242a5151d9410ea4dac865e1d3c0c751f175259b9b8458e9a3a0aa2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwxOnVgT2j854CWbaITZyegfXimvd7s16cO0h","fdaca7b65d2c39329fbeae73365e2bd40364af750d4b1a7bc266e972fc892cd7",1334,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJE7pgIrLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["weapon-c0935be106","1ffc8bf026a0bc5bb760cf4b39cc25d2a8e6423eb6314db9ae6112f32c3ed2d8","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeTjLExyV3OvUJQExAi0bGoIZDF74LqSnHRdp","e23a5deec1566ba999648fafa458df3df6df9d368ff339291800fbd9287f0760",2121,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnKq8fomojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["weapon-c229cdcfb5","cd5cbfc97d7ac6cb194357c9508cd2e0a6fa183c84ac84756af9032a9613f00c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWCy7xhvszvj71yaSYC0MDOmbko5q9JAGuLHf","b2bf0d874b2a120ec6d1d3bcef5e191d7d87594c6080882e0dfcfc35683f8bf6",1340,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuqwR8RCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["weapon-c3921731e5","4da36b6eabfe384eef20229258b6565021d84470ff8cb6613604c81a4e6254ae","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe8H0sXyV3OvUJQExAi0bGoIZDF74LqSnHRdp","6a6d99ebca40e171f6fed7aa102a2e0d665f328a65c9824539878a0186f4f9c1",1933,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOGDZZcpVHevxIThUauQkGJEBY3D2cPqy8f5s"],
  ["weapon-c50e59d938","a8b64c160d0ff40792fbe076158902202e9e444706c97f613d583f38f79e90c1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjUtBnZHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A","c6d6e2bd9b7ee9d223080b42730f3c02a5e1d669602c5589b99180db1e848dbf",1340,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoXWVc0Z9MPZpHJ7VliuEWDfATdxhv62SXnm4"],
  ["weapon-c58a325a62","0b1c11afa5b98587365a0cec91e6749e9471e2ec75e6f6f9f82c6d2f01070fb0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvQpPh0EmSnXwslYEpV1yOeNL8gMtqhjPdf36","d593dc01567f1a05032a2f061d3141d5ec960be6591e7ac51576f9d907fb1f0b",1952,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSVFPib3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["weapon-c60b95e5f9","c209330f8b02489ad57bc5c8a472499132d6365634ab1d6b6dca09580b25216d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyMvREjukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp","c1f4652add4ee8fff5f39805e550610a1444c3cecfaca8fe3266d1b78fb68e2a",2131,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIR2Y2KxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
  ["weapon-c630acae57","9ec18e22cc470c8726d92a15bbe885ee1634b28d777e59c78666e5a06b1c0ef2","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2Hhd7m0nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b","1279b346c672a2098308d820c405de5ca9a38bbc8e55bbc60eef576bcfbd072c",2132,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8OVql8kkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["weapon-c8b41947d7","4387f494ae1bae87396a0cde099f79b4f53019f2798699e04f359eede3b8d193","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVCNhOjF2veAXohUuE59nTQHRJIYjtiG18aF4","a966f916029cd905e983c40cb7a0795e3ae39454d4c5d607bb4785212f2c0dec",1963,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvf5tT4jEmSnXwslYEpV1yOeNL8gMtqhjPdf3"],
  ["weapon-c948543aa1","8e57457853a21459bfadb91bba58e99395934bc3efad040fc016d4c5a54d9ee0","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIKlReFxfOewksxBoS1HQCihpL7c42Ky9uUFv","4925a2a56e360de0136c45f1ab0816aa012e367b89c9fd2985d35d3566bd1d31",2167,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTXGOkEl5IU29dZYJPoOKSh5vmlqatMub3Eig"],
  ["weapon-c9b2d99568","3e937b2637bf5005687bcefa2d8b13cc074f07f7d45384e80ed651b1a0b56006","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMftokJrWYxAsuC7ofQn9pM45OD0ERqkdBXJ","f12e3c4ba3c69efed8b8aa6bf5016446dc709a0040b1f823d32c096514499f02",1990,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6TVqAhDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["weapon-ca0fff40aa","05972c90cd5c467960c6fa24f0959f884a1c39742aa7dfd6670147915b075694","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPlPdarpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","28acef419391d4457e1fa518bfb5c8fdfd695f60c71387a4c9604c7c5519d1c7",2175,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEKCugXLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["weapon-caf88011b9","14b88df5954eee8d398c6d1f454494b7a8b13648bf5904bffec2ab9c0296b58f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFdED2xG2iOewJtjGzvNcmEX3TBnoSfMDZPH4","8e51b42c8b5e5cfb57c6f3a403934225c3e01ef6756d809fa366537ed4f816a8",2153,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEGx21CLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["weapon-ccd8c04c53","3cefc2d7778ea456547493b2410afc554ad5e70215b17ef258b1156876a9be7c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwb1Af8T2j854CWbaITZyegfXimvd7s16cO0h","0bc5f6dfd7a4e8cad0121838aa08778bae1e8ebe42548a3d97443f93e84f4c80",2124,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH6DAPsQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["weapon-cd70911870","3958722835b58d08d2f282d34cc4e1ba6be7b9c8b83ede289a8fb9452fcabf05","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQbIUyGjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","8832bccbdaa76c8d0e02a75cd5424cfa5e72e111fa14fa888aa16aa27cc80b25",2128,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSyeOC23jWrEB7TyZlmpoAxMK5Qi16kNPVJuH"],
  ["weapon-cdd105c28d","c23af2c4a7dc4a35718c29cf04b360d300893c5b07e923af13565c3283ec0330","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDZ4eFkzEwoh0WXMnscL279N8ayVQUCbRzS3p","f85835c502c975444365587c4ce20887f6abc8eb89dd3bf49d923b9a09cf1acc",2174,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpo3nmB3bKBAOsGCHyl3Sk0mZFrgWPUdjMJ75"],
  ["weapon-d0418f2b80","f8ba89d0e3c67f460558edffed93f0ebe30d05c550ce53a02736c1dbdac8f444","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjpfTBM4XzPI8f1v96qBot0Q3wsUp2nxu7SMb","1d107298988149e1d9c068f17f61c5f1f8c0f45dbd6f202a917144e3dd3fd57b",2196,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUise5WILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  ["weapon-d2e440d73b","166ffe89a5786333119b9083b5e70acc97045fa9fdee15b4ccc41f47078b2851","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDyMUA1ezEwoh0WXMnscL279N8ayVQUCbRzS3","3188a80ab0218c58c7997ba201cda3e2a558148bde3293081d68f87cf2fe3bdb",1340,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1gonEe6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["weapon-d38f965d4c","279311197ed447924268a67ff5c2a3beb720012c1bb078a86a296947cdbe74ee","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOwjwljVHevxIThUauQkGJEBY3D2cPqy8f5sp","c25d9c9f3acb51ce54f3e3deade32d32d7fbbe388010780c48768c11b4e18101",1334,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ8U0RJjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  ["weapon-d3d798a214","ef91d2251ec3009e7c64e300aa4ba022e256633835bb86f42baabddd93d06535","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrK7U2JhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx","6fa491632a2ff456bfbf9969d16116270814842e984850e1a9ad81df86d5a26f",1342,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCwC7WK26OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["weapon-d4240c3248","9b7a7c604e1b01f5e397cf459df4c664f3ec1aaeceb5086d93a4c9ebcc449fed","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQn08IijhzBPya1rwfCIqOTU0cV5xgsMeo3u2","136f166b6685787b5e5bc006eeeaacf0298bb7e333ee66e33f2423b9a0e19453",1331,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlFJIt9rWYxAsuC7ofQn9pM45OD0ERqkdBXJU"],
  ["weapon-d53441243b","e737a55393bd07e394e5aadc564021bfe8fd4425f448259a3f48324bec5510c6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtxE23cHUYJDfpFXWm3nrcPluEtIZqyLkaSV1","80ec519c88949085307b12a680222f916cd0addc856b2d8f26904a221f7c645c",2153,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6hFsmmDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
  ["weapon-d6ee41d514","3028e7f6dae7da67dc343e82af6e062e6d47f97414770a24bbacc41c749ae61b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzO90YjemvaQu94EYJs8HpxVzofny6iPtbgCZ","897d1acfba6f24ceeffe41f678191df3193d56f0372aec0e21c6e7d8bbcd167d",2115,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuPOe6SCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
  ["weapon-d8577cd583","033d145722554e450ed768125fb9b52daade94f4d09934e2ad62e3c66869bd3f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmgNBP0HE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","eb8886cb2586498843b5d0129ff82754d160e4005a58d8c0d0becc1ff4ffa9ab",1343,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2iRL4DnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8"],
  ["weapon-d86e3934c2","e0a38a011edc31d7b5a5bc5764d8e74812287a267ef812b3878a6501fde14efd","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDEPii8zEwoh0WXMnscL279N8ayVQUCbRzS3p","532fd6ee49cd1173f6bd80280f53ff69a29e1079b65075d5c6ad068e4661e491",2126,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvjSfsJEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
  ["weapon-d8e2f67d8d","552a4c939ec8f0783fa9213991c0b804153423a6f9e94af1c2678334f3482cd6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1zuy4of6bo95WClq4K0wxZUmJcvThgdVenO3","fd6dcfad3c5c98692cc122c56d3b0095b990ef2224c6590731b97644376a75bd",1336,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy6YfSHukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["weapon-db6cefac6d","eea19cad2053964af9155f03068cf21afdcf11c6891be981a7c4a39887584a50","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe2V7jKyV3OvUJQExAi0bGoIZDF74LqSnHRdp","441247f3a791c0b236f4f97dc3588aac77a24316e01999d0c78096bda3bcb9c3",1305,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyN5plpukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp"],
  ["weapon-dc17a1c85e","e514a47a518a45aa5b562cc7e7a13bd15e9070a310601b60594d37b87603f7a6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJClCD5z26OYrIJuNP1pvSyz29edFtKbngjRcA","6d738d62c3ff49b0b7915c672163a6f1bb0d5588059f353d844ec3202b022829",2147,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5z8Dry797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["weapon-dc779e062d","5e406679594cb4b7d3b441813f9455b8837f21010889d5d5d10d4189e50910fd","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJD0EnTpzEwoh0WXMnscL279N8ayVQUCbRzS3p","61cfe6baeedcb29a1e4cfd73b9de67b337ead942c90e9eabca0cb8311a2cae60",1828,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDLQEjhzEwoh0WXMnscL279N8ayVQUCbRzS3p"],
  ["weapon-dd8bbdc5f0","bf59f66d618f6976575c864673ebdfa7d0984ffc4256e2c891798f7e40073866","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyXHh3OukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp","13e4dd762a4eb2cc2b6c6f6063a60a60c30c8579cf9f24d28f4dbb7acd8ec75f",1339,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJG6L2j2RfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["weapon-e06e3e90ec","41c47e3e7badc4cdf964802ac5854dad228d39534da3095fddabdc0db6805fc5","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1gImDU6bo95WClq4K0wxZUmJcvThgdVenO3P","0a35bc97f7d60f47d4f30b201a78c7833f540511fdf6a20cb9e950414d019a30",2206,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHX7n47QvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["weapon-e1ea50e1e1","414506a5aa889b0d4436ddf3234305c8e09534fbf3a9a285e4e37d75646851da","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhgiDouMfUBdnwAX5LTajlNc4mrgzi0RJtqpM","f46e15b851592755b5a99c48aa8bd699bbee02ecb49a06c47cc2e39f61b957e7",1336,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDyHPERXzEwoh0WXMnscL279N8ayVQUCbRzS3"],
  ["weapon-e20c12fc00","f59a464a022003b705387b6d7073d44270d86fb778cb280f0576c8c6f3199862","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjUoy6gHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A","59fddf5d995cbe62b4c732157b14e3e549fb354be2fac24befeeb526a634e274",2206,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1zgjor6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["weapon-e2dc5c018c","4796a638c92c5877c191c39f189b642f80ea9865b09a89ecd9ea5af18b3c709d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZO1jSYtaYQrBIUTu69nkMxWmS4ah0O7LVCp8","91650c208dcacac7f70644b2207d0efc06cdf1098ad6adf7906590d64a97e85f",1835,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHOfdTuQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
  ["weapon-e3467a6b22","ab08bb0dd984bddfaee6c6e68c988719447192ccb1f4b20d98081f049ef4986a","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOos4MPVHevxIThUauQkGJEBY3D2cPqy8f5sp","1ff7f8bfcc7f63b540b4143f8d24e365547dad410b5e2b5a85e52e1d08123913",1317,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnP6spRmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  ["weapon-e5c2ef63cd","66f02698f714b7e08353672c5179fd85e095a88be995da89ff25de67b070be1f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HjC5TFnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b","bd49a564c9e254a44afa2ffbbffca700bb579b10434a0c92469ae1d47f4629fe",2178,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFEf4wFG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
  ["weapon-e5f98a29c0","36c11a7c23877437cd6a514c407e2bb4a45e48c215f9484fb7e8dc77cbc323a3","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxEXFgAGWZsq9k0Von5rUfP6OgQ2TyptCKHS4","9d49819fa2d06e345873c3c40d8759a2bf100ac83eb635d278f3a72d8607c5a4",2149,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxbeu03WZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["weapon-e73e67c02e","e3faa67cb1f6a7f7eeb3df5725267b2828b83035860391effce677a7175d55ce","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2MpzcenMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","c8571756ad3f71f1b9a0d25da5f9a1724766509cb6af68065ec7fdea958ac945",2151,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQxrMvhmojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
  ["weapon-e970ab9fcd","cb2067cda3b89dda0a6fb1b8dcd61f1664f5cc84c3877a777a1343a92023694c","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3en3S68pYHJX5rdkUTfOKtvu2eGIELmSWqBx","cc11d35a105db4294d1e204cd6a8745565e413119fd0c18105cc450136986c6a",2127,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5vIMTH797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["weapon-eab98aecf6","0d9b31e034d22646a589eff9c6efa9023b39a6166c78f7f3c7947d2ce134401f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7154SLXKPBOUWGyFuM4DlL1v5HNTZhkte0z6","891b21b2ff8be1b8e29e918499ee2150f55e784c5796784558297f345caa37b0",1333,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzh9mRJemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["weapon-ead9cceda8","22b6eae2148b9d0a3630416c6449a0fe39268496d3dfa97f5cf7065fb0ef682f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJS1tUwM3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","7b622161803f3df0ecd41f912ec52959b3e7fff1df41d4f3497767dc7c62a320",1831,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7o9Gr8XKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
  ["weapon-eb385cf269","e535f754a76d0f348eddd48120dfd75ddb6a8f73fd37f6e4d9943cfc2d72bcc9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7Wsc71XKPBOUWGyFuM4DlL1v5HNTZhkte0z6","e6762182ea08017972afe4767930337ccfc56d98be2e92f28a62881f139f2bde",1343,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8mYZagkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q"],
  ["weapon-ee3c18e162","e2d41e6a144b006b2b6192ff5f7fc7a97af8bfd840b69a308b82960488809b49","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJY4sLaSOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d","0f10ccba55ef06d9a8efdb3a8ecadd862f3a98444c8ef90b1874508aa8997218",2152,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzxhFJoemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
  ["weapon-f08fab6aa1","07b418924a21fdf3d9f66a39a5cab5de465374d2a670aaa558dbbc15b6a305bf","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJup97LrCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","b3ec23c751d823e5d2849d26acd4067ce3b0988ff46ec627be6bc0f307ea334e",2177,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjrwQGkHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A"],
  ["weapon-f1dbce3ca1","04a4e2a8bf7188dba04a738e4a1e0d053e5d64eb018515bd0ccef687970ab499","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmgupbFHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","264860e542967a15a0ce99570e931638ee282155af262d386724c7fa61ecb4af",2169,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgUSQZ5cU9cpECTimBdjaqbNn7vQsxGR1wLk4"],
  ["weapon-f3fa0095b1","2dc937646b85b76c98b989439312d27e069745bb419a60d9c76ab4be967de0dd","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmu32Z8HE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","71af5f19d60e3c420b9d53543b09345fa48a9f1e6fe6b88759a39cfa22105de4",2162,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5ZmYn0797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["weapon-f4c1996242","870f948a94ba038a061cf0a5f004123da920f84eeae9f982bfa30bfc6c577704","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH3acCrQvYURJhgs76VZtf9wxpMa13Cq0iOnr","db70214077aa54dcf4810e6bfbe6861696dc960e9a3996678082212ad55b0b4a",2152,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqGPkGKdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn"],
  ["weapon-f4cd438076","134e25bb6b5e143a9a54653f0ffced217de78e4655598b0b67581d973fa65bb9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoYgTDBXZ9MPZpHJ7VliuEWDfATdxhv62SXnm","83f65abd6f617292a91d93a545d59b450fb5d0de445920cf97da9690b5c84868",2138,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJC5fTK126OYrIJuNP1pvSyz29edFtKbngjRcA"],
  ["weapon-f6936f8769","7c8e4fc91cf1cdd52c1e6b64605537b8fc3c71bbe4570ec386a8c146a08b89e1","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmtKCwA26OYrIJuNP1pvSyz29edFtKbngjRc","77b540ff4b2f05eb0cee9b71d8e6134099037103aa70cd65d26cc559869f58fa",2104,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaK56HHYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["weapon-f72b7ce47b","6d8f0ab0dedbc9616ce8622a76f21bf7dd420e8516e1eb117df8d93118317fb7","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGE5ueORfoVrha0LP4mAS5KM7wtiZbUNXJxdC","b59eeb9e11cdaa70d467cc4fef63eb31371952c6512f284b5c48f182c7ddc4c6",2153,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVN0NspF2veAXohUuE59nTQHRJIYjtiG18aF4"],
  ["weapon-f76fd4e187","79680e8fc33bf3860da9e475f402a4bd146a1cb9dfbeb465c68e28bcc185a11f","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7twbteXKPBOUWGyFuM4DlL1v5HNTZhkte0z6","8c420b1993c45426f39985b13d058c4373669a35d47ccea474cf743e6a8450e7",1335,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4hMBtOnlYIif5CL8BKvMsOh2ZnmS7yHt0jTD"],
  ["weapon-f7d7446e05","84e95b3404e96afe1dc275ba87c1e88cb7d64a59fa564b12d1471411a50568d9","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOpzc5cVHevxIThUauQkGJEBY3D2cPqy8f5sp","2c28a6d8e28d3cea69f98b6f59e9005b8289d80481aebafe2e594ce0c4c3aabc",2172,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH4lDbPhQvYURJhgs76VZtf9wxpMa13Cq0iOn"],
  ["weapon-f7d8090cbe","ca7ceb8102bc7ef28fc45f20a6fcfa366ba1fb728780e1aa6f373c579b6c0dfd","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6elIgknDfT5pyNCaUruzhPtAJqb8Kj9mc1nl","fe34ccc8b48f7700d03de1ad82a5b53982fd5faee58d6baecdfb7fbb125d008b",2124,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAac76zGoZUC4muiGcQNzjfEndY5y1w20B8hT"],
  ["weapon-f8c4e3c4a7","b2d633ff0cbd83b371aa2e28e4fbcbfa4179030dc1733ca1e7bea8823a2c5ace","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJavwqisYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk","f6717d658decc9ba7dcd0f6f869e49059e9f883333b1dd4ae2d54ef6a9c0a441",1334,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGzp7pURfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
  ["weapon-fbf04e67cd","d5415561488c9efd55e113b8478db10f5ff04d6676014a4c2460d840ffec421b","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJo2gYvUZ9MPZpHJ7VliuEWDfATdxhv62SXnm4","3d0b9a44a5e913eab58a23f264a7edbe8c7aad436b279c47dd75c182721d4fb0",2186,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAG4gaxoZUC4muiGcQNzjfEndY5y1w20B8hTW"],
  ["weapon-fd4c799491","d4a1ea50d4a44b29781480c44a1a79fccacd1cecd6dac2343d04702c08ed7296","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuIqZQcemvaQu94EYJs8HpxVzofny6iPtbgC","08e4aeeac0f6af2ac20fc9e848a843835495a8127829eda98e312b01f0083244",1964,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxkY788WZsq9k0Von5rUfP6OgQ2TyptCKHS4u"],
  ["weapon-fd987ca3d8","d5c7aa5e36024242c23f76f9cfaee7308f87673c48caa6b0a926f7614c999527","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8a1Jxfkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","01a3d6f75730b0dd788e3dc1f56250cde7ebe4ab2675f8c691876f240e2b75de",1834,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ19MEwL6bo95WClq4K0wxZUmJcvThgdVenO3P"],
  ["weapon-fe8528e72c","fe653c1b5301ac8ced014c24fcd4cb7c21d834105dfba4be9c20a2d8deeee2ce","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6ySGUhDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","f2213a5ce01ec0c94bac9f8b8ead2197c653227574e4897bdcce61f3a22faed8",2159,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qXHdUt797jl4ubX8xrRqTZasyMp2WA5eLGU"],
  ["weapon-feba1086d5","7b11727493589e015f0d2237770f321fbf3cc04928b615c48d3cd8f0c4c1c996","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQTTeuEjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","0cd52dc2ea6117468674b85e6f16c273de8431a0cc89c0649955c05acb417c38",1338,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEA1GvqLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["whip","b8740dd8df82e941e22ae280069af83061924a62619c0ff609d47f2b708e28f6","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHWELjUQvYURJhgs76VZtf9wxpMa13Cq0iOnr","bd5552fb43f87c18a5818ef60097539ed8e5de6bcb0f0227d6605b9e915dc66b",1658,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEC5TuoLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
  ["wide-hat","2a46735013c1c3ebb7d80b95d034d6802dac104b86a5274136663fa6ef11948d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhCQum9MfUBdnwAX5LTajlNc4mrgzi0RJtqpM","03dd6356b09a51735d6d211e1c1dac6f1bd591fc2b81e5af99c64df99c5bdf9e",1554,"headgear","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJabbdstYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
  ["yT1hFiwBqw7ZTu3eQOW9P","f874df7ee62866f91e90cf04d1df0531fd7bbc7bd2d5879de804f5c1a96e9d5d","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnT6ZsNmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","8b85df3c0ad19c8a43279d0d50625b3d7d4e46b53e8fdefa76d1831e79f1ce30",1546,"equipment","https://uploadthing.b-cdn.net/f/Hzww9EQvYURJavtzIbYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"]
]', '$[*]' COLUMNS (
    assetId VARCHAR(32) PATH '$[0]',
    sourceRevision VARCHAR(64) PATH '$[1]',
    modelUrl VARCHAR(191) PATH '$[2]',
    modelSha VARCHAR(64) PATH '$[3]',
    modelBytes INT PATH '$[4]',
    modelCategory VARCHAR(32) PATH '$[5]',
    posterUrl VARCHAR(191) PATH '$[6]'
  )
) AS model ON CAST(asset.`id` AS BINARY) = CAST(model.assetId AS BINARY)
SET asset.`characterConfig` = NULL,
    asset.`characterManifest` = JSON_OBJECT('format', 'model', 'url', model.modelUrl, 'sha256', model.modelSha, 'bytes', model.modelBytes, 'category', model.modelCategory),
    asset.`image` = model.posterUrl,
    asset.`licenseDetails` = '',
    asset.`url` = '',
    asset.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE CAST(asset.`id` AS BINARY) = CAST(model.assetId AS BINARY)
  AND asset.`type` = 'CHARACTER'
  AND CAST(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(asset.`characterManifest`, '$.sha256')), SHA2(COALESCE(CAST(asset.`characterConfig` AS CHAR), 'null'), 256)) AS BINARY) = CAST(model.sourceRevision AS BINARY);

-- Authored practice figures retain an existing staff design with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('training-dummy', 'Training dummy', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmRJcXHE4IMO5Goa7cgLxPJ0VC6lU8vbt1ApT', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmRJcXHE4IMO5Goa7cgLxPJ0VC6lU8vbt1ApT', TRUE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSk8swH63jWrEB7TyZlmpoAxMK5Qi16kNPVJu","sha256":"b586b57f94ec343dde9af11f6e09f7d13ae19a31f5e629d0f274f2a64f73114f","bytes":655,"category":"body","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Authored equipment keeps any existing staff configuration with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('elemental-staff', 'Elemental staff', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcVxWN7SnxBpQqGNDcTHbLmYz8uXAl3oa54ti', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ71Em51XKPBOUWGyFuM4DlL1v5HNTZhkte0z6","sha256":"71b0ae7b5dd45cf2dd1c3db366051c8aead4869fe563ce7d97bde818d5df8287","bytes":2063,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Authored equipment keeps any existing staff configuration with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('great-katana', 'Great katana', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw9FuizT2j854CWbaITZyegfXimvd7s16cO0h', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpMUPIXbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","sha256":"1dbb2a5ccedde12a4f8026a9eb6373b86a7defdc82c188ad0a16a8efee17ac26","bytes":1969,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Authored accessories retain any existing staff design with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('neck-wrap', 'Neck wrap', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxp1G7cWZsq9k0Von5rUfP6OgQ2TyptCKHS4u', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0QM8YKgrYldRWJcD6vE10SjNsXHeA9pVMfQi","sha256":"572be27c05f207a23d1bc9b00f2e3b4b2058f7e3b80f0c210f54c59c5c6253c9","bytes":1519,"category":"equipment","format":"model"}'),
('back-polearm', 'Back-mounted polearm', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzTBXVHemvaQu94EYJs8HpxVzofny6iPtbgCZ', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmgUkxkHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","sha256":"ef576f36cde35a6e8f1bda2c89adbb05549df78d3ab262c25d340c0296985644","bytes":1478,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Elemental character designs retain existing staff configuration.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('flame-aura', 'Flame aura', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzYiksvemvaQu94EYJs8HpxVzofny6iPtbgCZ', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcEGVlaSnxBpQqGNDcTHbLmYz8uXAl3oa54ti","sha256":"40e1a7b2eb2ada3429895d79b5d2272e686d4d0129642c3b42f68adde19f4eeb","bytes":1310,"category":"equipment","format":"model"}'),
('glowing-eyes', 'Glowing eyes', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ19VycX6bo95WClq4K0wxZUmJcvThgdVenO3P', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1UmgMl6bo95WClq4K0wxZUmJcvThgdVenO3P","sha256":"2cba9756d68f959855021183a6abe366da91e1a76438a7197e6a419bb3baff6d","bytes":1173,"category":"accessory","format":"model"}'),
('shadow-body', 'Silhouette body', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTieZbI5IU29dZYJPoOKSh5vmlqatMub3EigH', '', TRUE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPQ0bNlpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","sha256":"172d1ec0833d35e55bfbd9565ac0b2cbd43bc52b30aea046a820e07ccf8ae5ad","bytes":1195,"category":"body","format":"model"}'),
('shadow-head', 'Featureless head', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjjEoOU4XzPI8f1v96qBot0Q3wsUp2nxu7SMb', '', TRUE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0SkfhiFgrYldRWJcD6vE10SjNsXHeA9pVMfQ","sha256":"ec0e25ecdf4f9ca27f459c5797c245735020ca6c0637ad6ae6e4df92096fcd07","bytes":1005,"category":"head","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Patterned garments preserve existing staff designs.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('wind-mantle', 'Spiral mantle', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJG5mJ1GRfoVrha0LP4mAS5KM7wtiZbUNXJxdC', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxSBlP4WZsq9k0Von5rUfP6OgQ2TyptCKHS4u","sha256":"b2e757fd24bfe1663f18a5cfef82f93c3cd331d905656324f345090ffdde5c0d","bytes":1571,"category":"equipment","format":"model"}'),
('wind-robe', 'Spiral robe', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHDTGVBQvYURJhgs76VZtf9wxpMa13Cq0iOnr', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCMAoiO26OYrIJuNP1pvSyz29edFtKbngjRcA","sha256":"07f5b5fd8f6ba06b74c7712e7e49f7cc2c4c25f20e1c77d4712d3bec08e48b9a","bytes":1875,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Ceremonial garments and headwear preserve existing staff designs.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('ceremonial-wrap', 'Ceremonial wrap', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0SkYHw4grYldRWJcD6vE10SjNsXHeA9pVMfQ', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEKDYooLfKL5D7TAFe29bymSaPCIQ846MdzGg","sha256":"ac8efeff0b7ef59023f404f7de4bad25c93bf95dd3bb1bd1f419dfbbdc91df84","bytes":1796,"category":"equipment","format":"model"}'),
('pact-horns', 'Swept horns', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8AgIaRkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8QJ5GVkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","sha256":"846c432c4340e836bff42472ae93ef412b234541b696547d20601793089d460d","bytes":1175,"category":"headgear","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular energy effects preserve existing staff designs.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('crimson-aura', 'Crimson aura', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSpYrPr3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgpMNHFcU9cpECTimBdjaqbNn7vQsxGR1wLk4","sha256":"3ee5ed78c1b6ae163eca105deee2e95f13125a9c4fba0956af21699283129a7d","bytes":1337,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Fitted character parts update only their unchanged published definitions.
UPDATE GameAsset SET characterManifest='{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJq4eVBUdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn","sha256":"1a3e019008f5447512f34e253289962cf49ac6e00227408abbc1fa15b05f593c","bytes":1814,"category":"equipment","format":"model"}', image=IF(image='https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0SkYHw4grYldRWJcD6vE10SjNsXHeA9pVMfQ','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7Z0IccXKPBOUWGyFuM4DlL1v5HNTZhkte0z6',image), updatedAt=CURRENT_TIMESTAMP(3)
WHERE CAST(id AS BINARY)=CAST('ceremonial-wrap' AS BINARY) AND type='CHARACTER' AND JSON_UNQUOTE(JSON_EXTRACT(characterManifest,'$.sha256'))='ac8efeff0b7ef59023f404f7de4bad25c93bf95dd3bb1bd1f419dfbbdc91df84';

UPDATE GameAsset SET characterManifest='{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJP4QmsDpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","sha256":"62d481fe166f81a976c719dc933d3ad904effaa5af5600360bf8bce380842da9","bytes":1151,"category":"headgear","format":"model"}', image=IF(image='https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8AgIaRkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeVDh6oyV3OvUJQExAi0bGoIZDF74LqSnHRdp',image), updatedAt=CURRENT_TIMESTAMP(3)
WHERE CAST(id AS BINARY)=CAST('pact-horns' AS BINARY) AND type='CHARACTER' AND JSON_UNQUOTE(JSON_EXTRACT(characterManifest,'$.sha256'))='846c432c4340e836bff42472ae93ef412b234541b696547d20601793089d460d';

-- Natural hairstyle choices preserve any existing staff design.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('hair-flowing','Flowing Hair','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnC8RlimojJ0EqeDCvBrNmZaXVdY97gSpOWiA','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdwflucP62PI3ciLaYzgVX8FopBADxSrGmvQl","sha256":"ba918a4fa0756edc2140801bada96e04868ce83c3b514038bf4551cd7faa1c4c","bytes":1294,"category":"hair","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Court clothing and equipment preserve existing staff designs.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('court-coat','Court coat','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2tMONYukVH2MI5Lo4ehEfAXvZdcmtWqPg7r','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwDXwYqT2j854CWbaITZyegfXimvd7s16cO0h","sha256":"1cace9ca7ebefe818b43ac94a359e91ad475c19a6a8373f45c8ccdcca442c12f","bytes":1769,"category":"equipment","format":"model"}'),
('court-tricorn','Court hat','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvfPt2d8EmSnXwslYEpV1yOeNL8gMtqhjPdf3','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw7bt2i0T2j854CWbaITZyegfXimvd7s16cO0","sha256":"e99b826ed36de6e23fcd1b187b4870e1b57c2ec9fbe460b7f055020f4991aa15","bytes":1567,"category":"headgear","format":"model"}'),
('jewel-staff','Jewelled staff','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7snn9oXKPBOUWGyFuM4DlL1v5HNTZhkte0z6','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOMXutMVHevxIThUauQkGJEBY3D2cPqy8f5sp","sha256":"a2c5849e2fd21c47d6eb3181c2d09c06b4994d1ec0c08d718b55042f669f8431","bytes":1740,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Fitted armour preserves existing staff designs.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('tactical-cuirass','Tactical armour','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPG5g2gqIOpAoLKbZ4nW9Rsil2V67yuFwQhq','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu6K9NUCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","sha256":"cf328497e6920830d63ff14194fb06111abe2031f5cfe067d02f7d68dd9f884a","bytes":1576,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Floor contacts and hairstyle colours update only unchanged published definitions.
UPDATE GameAsset SET characterManifest='{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFe7pjTG2iOewJtjGzvNcmEX3TBnoSfMDZPH4","sha256":"43eb35ae2cec9ad4f7b1ee5622e05447e1e665ebebb86f034b58b841691d8de3","bytes":1310,"category":"hair","format":"model"}', image=IF(image='https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxEv4ezqWZsq9k0Von5rUfP6OgQ2TyptCKHS4','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDjsrn0zEwoh0WXMnscL279N8ayVQUCbRzS3p',image), updatedAt=CURRENT_TIMESTAMP(3)
WHERE CAST(id AS BINARY)=CAST('hair-long' AS BINARY) AND type='CHARACTER' AND characterConfig IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(characterManifest,'$.sha256'))='0e71d6f077c247cb4dc1c77037faac9bfd9a6eff6aee372546b4d76ace2637d8';

UPDATE GameAsset SET characterManifest='{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunj7dZhCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8","sha256":"79a8d7f3eaf365614339a40a11a8ec426ed5b46177ef34d8aeee4fe4029b48ab","bytes":1468,"category":"equipment","format":"model"}', image=IF(image='https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0vHljRgrYldRWJcD6vE10SjNsXHeA9pVMfQi','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuxEUImCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b',image), updatedAt=CURRENT_TIMESTAMP(3)
WHERE CAST(id AS BINARY)=CAST('mask' AS BINARY) AND type='CHARACTER' AND characterConfig IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(characterManifest,'$.sha256'))='732f08206274200415290aec68505bffe7828ec229247d50ce43a115c0e04f01';

-- Tide clothing and equipment preserve existing staff designs.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('tide-robe','Tide robe','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGg8FDuqRfoVrha0LP4mAS5KM7wtiZbUNXJxd','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2bwplInMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","sha256":"6f5ba8d97eb8465139e99a11621eb2968eb75004d40d8d1cdf43d0da23a51e8f","bytes":1738,"category":"equipment","format":"model"}'),
('tide-aureole','Tide headpiece','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6e1N4dDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOG9FtQTVHevxIThUauQkGJEBY3D2cPqy8f5s","sha256":"ced334cbbdf8fcfeda45e0718cc2a52d407984273012905ec15eb6581ed742e2","bytes":1567,"category":"headgear","format":"model"}'),
('tide-beard','Flowing elder beard','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTXaSWKq5IU29dZYJPoOKSh5vmlqatMub3Eig','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJY2xDksOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d","sha256":"075d22a694c7f0dbfe163b36ddca907347f40b39dd769aa44b5970a0fe90ee08","bytes":1278,"category":"beard","format":"model"}'),
('tide-trident','Tide trident','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJykOCliukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJM8RGNPtsO4cexqW2RDgkE3zZbNXSFGitmnar","sha256":"1b86f4a9ccf224a60fb151b5b17db40102c0094f31d180ebb3a1987cec670614","bytes":2042,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Reed clothing and accessories preserve existing staff designs.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('reed-coat','Reed coat','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUWvms8nILCIhwPniJ69VxpvAbTDWkOyGzS8r','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJriC80dhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx","sha256":"657f81720bf25f858df680acbdc77a97a6f0649a707729b567973a33a8318d56","bytes":1813,"category":"equipment","format":"model"}'),
('bamboo-flute','Bamboo flute','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHkAGdYQvYURJhgs76VZtf9wxpMa13Cq0iOnr','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuC75IWemvaQu94EYJs8HpxVzofny6iPtbgC","sha256":"95bc45c7360f12c63e68ad3f02f7f070aef1a8e86d331c384fb3af28a8bb5080","bytes":2019,"category":"equipment","format":"model"}'),
('hip-gourd','Hip gourd','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPOc3hUqIOpAoLKbZ4nW9Rsil2V67yuFwQhq','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJO5G5KiVHevxIThUauQkGJEBY3D2cPqy8f5sp","sha256":"ebb7add8089dfe56c018d46c11bfa55fcd2d103ea9767ee5313f0839659b1a8a","bytes":1543,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

UPDATE GameAsset SET characterManifest='{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3jSbGV8pYHJX5rdkUTfOKtvu2eGIELmSWqBx","sha256":"7afec6970a51173da2805b18d8cba38b5c59acfaf9bfea32f60ed0352756fc9b","bytes":1106,"category":"hair","format":"model"}', updatedAt=CURRENT_TIMESTAMP(3)
WHERE CAST(id AS BINARY)=CAST('hair-messy' AS BINARY) AND type='CHARACTER' AND characterConfig IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(characterManifest,'$.sha256'))='5762ff2a53a79211c85c3f2fb99596d099927fd102cd52e77993431741f302cc';

-- Cinder armour and equipment preserve existing staff designs.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('cinder-mail','Cinder armour','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJms6TUcHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXabmyAqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv","sha256":"dfe9b64346a044d2742781184377b1e7d2df577f92f011db043ad1ba0ab23afd","bytes":1699,"category":"equipment","format":"model"}'),
('cinder-cowl','Cinder hood','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTu4oCx5IU29dZYJPoOKSh5vmlqatMub3EigH','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVRBZaVnF2veAXohUuE59nTQHRJIYjtiG18aF","sha256":"a9ee3982a2d8abc8a5e80f3749aa8c0e2fac2cbe4fa74e7d902e6248954aa01c","bytes":1618,"category":"headgear","format":"model"}'),
('cinder-sabre','Cinder sabre','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXNHtoSqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7jsw6BXKPBOUWGyFuM4DlL1v5HNTZhkte0z6","sha256":"8418bf6d0d1f60315d9ab4ebaefbf98430f6372d3b2418895014ce596f850b17","bytes":2079,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Ember clothing and equipment preserve existing staff designs.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('ember-body','Ember body','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8BDDhEEkkp45TvAnoIBa0rtCf1lbyXYjVKQ2','',TRUE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0v8TRSgrYldRWJcD6vE10SjNsXHeA9pVMfQi","sha256":"227cc05d7477e7585246af6d58fb17b09a833b19a4fd836e009a67594293162e","bytes":1865,"category":"body","format":"model"}'),
('ember-crown','Ember crown','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJx15lLiWZsq9k0Von5rUfP6OgQ2TyptCKHS4u','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcRFQRJSnxBpQqGNDcTHbLmYz8uXAl3oa54ti","sha256":"dcda1baa4de2a4c21ed5643ebfc74c6a10cfa90c45c90b783158bb4c5aae34c5","bytes":1733,"category":"headgear","format":"model"}'),
('ember-raiment','Ember mantle','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVWjRKIF2veAXohUuE59nTQHRJIYjtiG18aF4','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxE54SZhWZsq9k0Von5rUfP6OgQ2TyptCKHS4","sha256":"7e83218315858d784bd29602a677b1ed70d7ff6f516d493d5755a98a085618d6","bytes":1755,"category":"equipment","format":"model"}'),
('ember-cleaver','Ember cleaver','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmAvQizHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmiu5yQHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","sha256":"074fccd27274ecdba55e6ffc85a6e10e056532a234af59206a28710a828d971e","bytes":2027,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Custom molten body preserves existing staff designs.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('magma-body','Magma body','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpoSNQ4NbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75','',TRUE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQLVADKmojJ0EqeDCvBrNmZaXVdY97gSpOWi","sha256":"1ea69350baf2cfaf103a9fe5ca2879a7c7e195bfc8ab96deb611c6b6cae33630","bytes":2591,"category":"body","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Guard anatomy and clothing preserve existing staff designs.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('guard-body','Guard body','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HtKj3tnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b','',TRUE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJx0fcoHWZsq9k0Von5rUfP6OgQ2TyptCKHS4u","sha256":"9b3c76fd06794f27dde7d03099ca649bdb2960ce173aaebde63f72a5e15d3be5","bytes":1360,"category":"body","format":"model"}'),
('guard-head','Guard head','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5IrUMc797jl4ubX8xrRqTZasyMp2WA5eLGUP','',TRUE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnMpWXRmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","sha256":"b4d73e388780152638dad2a9d33e78637668667eafca2be935a28427060591b0","bytes":1813,"category":"head","format":"model"}'),
('guard-cowl','Guard cowl','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmmuuAzHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap','',FALSE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuQO8rDemvaQu94EYJs8HpxVzofny6iPtbgC","sha256":"95c6ca4c8c01223d441ed5449c3119fb633602d7ad71e09575006ba331311133","bytes":1398,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Painted target anatomy uses fitted native motions and preserves staff-defined designs.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('probe-dummy','Probe dummy','CHARACTER','https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEmBGiHLfKL5D7TAFe29bymSaPCIQ846MdzGg','',TRUE,'',NULL,'{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcqhGwlSnxBpQqGNDcTHbLmYz8uXAl3oa54ti","sha256":"d38ef53d01849304a799e540f99efb0635dac732dc510dc6321c73592bf40a44","bytes":2760,"category":"body","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Round frames retain visible eyes and the shared face attachment.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('round-spectacles', 'Round spectacles', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpihW6hbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgrVyncU9cpECTimBdjaqbNn7vQsxGR1wLk4t","sha256":"3b1219bda4b8822254be47e16c8554afe6fcdc7d4d23647a337c99885dc7ae22","bytes":1467,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Training tops share the body rig and expose separate fabric, collar, cuff and wrist-wrap dyes.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('student-wrap-top', 'Wrap training top', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZOBbWLKaYQrBIUTu69nkMxWmS4ah0O7LVCp8', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJneatlgmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","sha256":"07e0a5b9301cadd8ccf978d5c27eb6d6d30368fd779e00df243d344c15ce33f3","bytes":1758,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('training-wrap-trousers', 'Wrapped training trousers', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHGn926QvYURJhgs76VZtf9wxpMa13Cq0iOnr', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWrfTF9vszvj71yaSYC0MDOmbko5q9JAGuLHf","sha256":"f3abfb8bc4143f34a222ac8b06f6318ab6b406ac9ee711d188483dc73ff9dfaa","bytes":1560,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('open-toe-training-sandals', 'Open-toe training sandals', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTke0R85IU29dZYJPoOKSh5vmlqatMub3EigH', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc2FpcYSnxBpQqGNDcTHbLmYz8uXAl3oa54ti","sha256":"bb791b894edacc1f074b8e0e31a8c9158ceb9913e84ecb67992978bf34c71a10","bytes":1537,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Field clothing and accessories retain independent dyes and preserve staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('field-wrap-top', 'Field wrap tunic', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPsoiDTpKeUGyX2kj6u45AOQiSa1zYH0mqZoc', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQ4Qzz5mojJ0EqeDCvBrNmZaXVdY97gSpOWi","sha256":"2846e9028f401a24ac241d2fb081b654b0465a747e20508118df1b1788a7be97","bytes":1773,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('field-wrap-trousers', 'Field trousers', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgB8g5CcU9cpECTimBdjaqbNn7vQsxGR1wLk4', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0ScAiscgrYldRWJcD6vE10SjNsXHeA9pVMfQ","sha256":"5ddf1cad578da6f98f6c86ac145c371d1eaf487a00965fa519d19bc5d8bbcbb0","bytes":1544,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('field-sash-pouch', 'Field sash and pouch', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ63skArDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRydTMU0udmODoNtpa0FMcwI4k2Eq7nJhyvjl","sha256":"8d946f0b3b4ff440c7905a355911bc278af8f53dd3cadb98019130f2b2ff03c6","bytes":1552,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('fingerless-gloves', 'Fingerless gloves', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxbbJtdWZsq9k0Von5rUfP6OgQ2TyptCKHS4u', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjMb5auHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A","sha256":"701fc60d1e421325249963fb3ccbfd453a4bdd3ed966bf06c0c0e5f6c9a79368","bytes":1616,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('hair-low-spikes', 'Low spikes', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpD00j6bKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnVrlzgmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","sha256":"01ee4124cd4d5e0e8b401df6ff591d62875d2e09fb2c9f6907963f1315248035","bytes":1276,"category":"hair","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Sheathed equipment stays selectable without replacing held weapons or staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('hip-sheathed-knife', 'Hip-sheathed knife', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQLhI24mojJ0EqeDCvBrNmZaXVdY97gSpOWi', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTItqPG5IU29dZYJPoOKSh5vmlqatMub3EigH","sha256":"7941cef1c081721de4a69dd79fe9d97c8f60693aab8a55711f0c2dc2f0ea016b","bytes":1527,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- River clothing and hair retain independent palettes and preserve staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('river-wrap-tunic', 'River wrap tunic', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjLlYsdHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc9wXNISnxBpQqGNDcTHbLmYz8uXAl3oa54ti","sha256":"997dd579bc69d13c0c19e045a800a4d3b52d16b883ddda18a10b73b7a0aec432","bytes":1873,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('river-wrap-trousers', 'River trousers', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy65TllukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEJNgFALfKL5D7TAFe29bymSaPCIQ846MdzGg","sha256":"b0ed0f605380c3052f85c5e48b7a775837c22d3127dfcf658624afdc7885e1dd","bytes":1613,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('river-braid', 'Side braid', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJX7G6vfqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJd853SZP62PI3ciLaYzgVX8FopBADxSrGmvQl","sha256":"2dd1f0614b2b62b54557b001fa9aabe889b604cabec0316bc6593e151238b8d9","bytes":1279,"category":"hair","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Ragged tunics retain separate fabric, collar, wrap and sash palettes.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('ragged-wrap-tunic', 'Ragged wrap tunic', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWzCsKuvszvj71yaSYC0MDOmbko5q9JAGuLHf', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlFT9jUrWYxAsuC7ofQn9pM45OD0ERqkdBXJU","sha256":"a9f9e72bee866659dffee6cb7d59cb4786e71393eeba1e67af2fbd3cdd5c86f3","bytes":1910,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('marsh-wrap-tunic', 'Patterned wrap tunic', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMLwNQ2rWYxAsuC7ofQn9pM45OD0ERqkdBXJ', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHcvPs5QvYURJhgs76VZtf9wxpMa13Cq0iOnr","sha256":"5a167bbf9d8536a5f7bf3c4132faf4738cdc298bc6623e0bb38ade143d774b6f","bytes":2112,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('marsh-wrap-trousers', 'Patterned wrap trousers', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc2Q7WaSnxBpQqGNDcTHbLmYz8uXAl3oa54ti', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1fVe1l6bo95WClq4K0wxZUmJcvThgdVenO3P","sha256":"d325c5bc52cbc315f3cf044223883a8a9287747f521ee6d84fc0fa80eaf8d984","bytes":1803,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('hair-low-knot', 'Low knot', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5lC8ny797jl4ubX8xrRqTZasyMp2WA5eLGUP', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCcHRZg26OYrIJuNP1pvSyz29edFtKbngjRcA","sha256":"456ad7b3259b537ab03d59b2c0fe904e061068060ebf5311969a80dcca8c4056","bytes":1120,"category":"hair","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('conical-travel-hat', 'Wrapped travel hat', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGgcdTo7RfoVrha0LP4mAS5KM7wtiZbUNXJxd', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJadEhsfYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk","sha256":"39c501a63a764a25d8712717b3deccccd0097f0585439b17ab8d45fbe24ac5c1","bytes":1636,"category":"headgear","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('crewneck-shirt', 'Crewneck shirt', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcVWJLLSnxBpQqGNDcTHbLmYz8uXAl3oa54ti', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu4cLPbCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","sha256":"0499b0a4c017afc585522983f7bb8544db54221e50cb9bd7358c096ccd3696b7","bytes":1694,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('cloth-wrist-wraps', 'Cloth wrist wraps', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5DTqcO797jl4ubX8xrRqTZasyMp2WA5eLGUP', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCzuMDJ26OYrIJuNP1pvSyz29edFtKbngjRcA","sha256":"31da44f509dd65ae2f52dfaa8c868bc773e931b67527c0b03305f04131cfca55","bytes":1283,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('smooth-face-mask', 'Smooth face mask', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJqq42tudkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuIW1nKCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","sha256":"090079246ac377f388e108cbd2fa3b651cbc1ceb2f4ba5d8897ab519c51b8c8d","bytes":1497,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('rounded-hood', 'Rounded hood', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHOaU2BQvYURJhgs76VZtf9wxpMa13Cq0iOnr', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDpKxyOzEwoh0WXMnscL279N8ayVQUCbRzS3p","sha256":"5c9df989224b10a705c51a2a4e15426f1992d61aa17e04c59fa8af5a742e8678","bytes":1328,"category":"headgear","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('segmented-field-vest', 'Segmented field vest', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYFcp7v9OMAlNnPZ41ev6fCGcFK3hmjX9I8W7', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg2EhUFcU9cpECTimBdjaqbNn7vQsxGR1wLk4","sha256":"f01993ac070259b7cda63d60c0f89b038bc639795b1a1071e5496b8d232eaf7b","bytes":1521,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('field-armguards', 'Field armguards', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ83pBiwkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ07YXhkgrYldRWJcD6vE10SjNsXHeA9pVMfQi","sha256":"ab8251fea5515010e40705ddc4d5c8ad84ecf4f5cedc4b5b6c699b62b10461a4","bytes":1191,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('leaf-spear', 'Leaf spear', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTpF3Sk5IU29dZYJPoOKSh5vmlqatMub3EigH', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDtXLx3zEwoh0WXMnscL279N8ayVQUCbRzS3p","sha256":"01a23c5afbac8747e85f2367e0cd34a2d99a1971e7d3c2b80ae5f1146233ec54","bytes":5378,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
-- Equipment-compatible garment definitions preserve staff-owned references and configuration.
UPDATE `GameAsset` AS asset
JOIN JSON_TABLE('[["ragged-wrap-tunic",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlFT9jUrWYxAsuC7ofQn9pM45OD0ERqkdBXJU","sha256":"a9f9e72bee866659dffee6cb7d59cb4786e71393eeba1e67af2fbd3cdd5c86f3","bytes":1910,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2iUcxlnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","sha256":"83ffc4c19ea2454deab442011eee09cecdc43303a412a4b27995e36e3f05dfe0","bytes":1948,"category":"equipment","format":"model"}],["marsh-wrap-tunic",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHcvPs5QvYURJhgs76VZtf9wxpMa13Cq0iOnr","sha256":"5a167bbf9d8536a5f7bf3c4132faf4738cdc298bc6623e0bb38ade143d774b6f","bytes":2112,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJD5nkrdzEwoh0WXMnscL279N8ayVQUCbRzS3p","sha256":"0eeccb07b5f2c7855d3682e2f69e1799493f49d492da63976bba1d2e41da6f42","bytes":2083,"category":"equipment","format":"model"}],["river-wrap-tunic",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc9wXNISnxBpQqGNDcTHbLmYz8uXAl3oa54ti","sha256":"997dd579bc69d13c0c19e045a800a4d3b52d16b883ddda18a10b73b7a0aec432","bytes":1873,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvmfgChEmSnXwslYEpV1yOeNL8gMtqhjPdf36","sha256":"55d5400866f4e558f67c8e9cdfe7bb0199bc574c4d37fa1ac0192887ad852708","bytes":1848,"category":"equipment","format":"model"}],["river-braid",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJd853SZP62PI3ciLaYzgVX8FopBADxSrGmvQl","sha256":"2dd1f0614b2b62b54557b001fa9aabe889b604cabec0316bc6593e151238b8d9","bytes":1279,"category":"hair","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJI48oGuxfOewksxBoS1HQCihpL7c42Ky9uUFv","sha256":"667df58902e1cf0390f4410a2d279d07fe07b1473bd390fd1821cba1bc255ac0","bytes":1301,"category":"hair","format":"model"}]]', '$[*]' COLUMNS (
  id VARCHAR(32) PATH '$[0]',
  previousManifest JSON PATH '$[1]',
  nextManifest JSON PATH '$[2]'
)) AS source ON BINARY asset.`id` = BINARY source.id
SET asset.`characterManifest` = source.nextManifest, asset.`updatedAt` = CURRENT_TIMESTAMP
WHERE asset.`type` = 'CHARACTER' AND asset.`characterConfig` IS NULL
  AND asset.`characterManifest` = source.previousManifest;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('field-shoulder-guards', 'Field shoulder guards', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2WX5A4nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2ovoVbnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","sha256":"4b8fc28e5205954ee81d08f6bb132243ea3e0454b9de1ddc61a54955a512cae1","bytes":1380,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
-- Fitted hand poses preserve staff-owned references and configuration.
UPDATE `GameAsset` AS asset
JOIN JSON_TABLE('[["katana",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ05tr5CgrYldRWJcD6vE10SjNsXHeA9pVMfQi","sha256":"13d95c171c0c6f26611800d374577bcd347c5b87950798ad9eedcc58c7da99e9","bytes":2017,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVWicqHF2veAXohUuE59nTQHRJIYjtiG18aF4","sha256":"29ec01a96755f9044a6c8d358541098dcf79d64f4f10478b2b0e69d45f11318a","bytes":3551,"category":"equipment","format":"model"}],["great-katana",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpMUPIXbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","sha256":"1dbb2a5ccedde12a4f8026a9eb6373b86a7defdc82c188ad0a16a8efee17ac26","bytes":1969,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdkCffhP62PI3ciLaYzgVX8FopBADxSrGmvQl","sha256":"53a780544b400250ba2f7c860eee61222a417a0cc0e056d4a1906223b9a80460","bytes":3492,"category":"equipment","format":"model"}],["dagger",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeLL1ntyV3OvUJQExAi0bGoIZDF74LqSnHRdp","sha256":"c756ba64e5819c18b15d28521667702349b549e3e8af1e116be9a3f834ff6031","bytes":1987,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuovDKJCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","sha256":"aea3586d735f66e0ad38000793d17485dc61a3bb5ae404cd84154b0b9c2f1d4f","bytes":3517,"category":"equipment","format":"model"}],["paired-daggers",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaVK15P7YYfKMcJ2B5EmWt6VsNgqxpG8OSXAQ","sha256":"70cd9384cbe0c7674c65dd3e30439427d50f6b4d4a5e9d4151f41d9538c3e11f","bytes":2134,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5KhXxz797jl4ubX8xrRqTZasyMp2WA5eLGUP","sha256":"fcb8e373c63f7508a49b18698d2eda479442c56811c25c3bc10309b64e2e53ec","bytes":3748,"category":"equipment","format":"model"}],["paired-katana",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1xsLl36bo95WClq4K0wxZUmJcvThgdVenO3P","sha256":"bdf519344a8f7f2c711348993aa7d644117fad365037265fee8f3ca2b49b8634","bytes":2163,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSkBcRhm3jWrEB7TyZlmpoAxMK5Qi16kNPVJu","sha256":"c59fccc77ef713bbc691332de1591ff608ef1788da0094b3b1ed4ce3c6a7fad6","bytes":3785,"category":"equipment","format":"model"}]]', '$[*]' COLUMNS (
  id VARCHAR(32) PATH '$[0]',
  previousManifest JSON PATH '$[1]',
  nextManifest JSON PATH '$[2]'
)) AS source ON BINARY asset.`id` = BINARY source.id
SET asset.`characterManifest` = source.nextManifest, asset.`updatedAt` = CURRENT_TIMESTAMP
WHERE asset.`type` = 'CHARACTER' AND asset.`characterConfig` IS NULL
  AND asset.`characterManifest` = source.previousManifest;
-- Baked mantle motion preserves staff-owned references and configuration.
UPDATE `GameAsset` AS asset
JOIN JSON_TABLE('[["wind-mantle",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxSBlP4WZsq9k0Von5rUfP6OgQ2TyptCKHS4u","sha256":"b2e757fd24bfe1663f18a5cfef82f93c3cd331d905656324f345090ffdde5c0d","bytes":1571,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmaEF1LHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","sha256":"a613a4def1b722986832b5f115d3556e32c316306662665c2a1c90bb21a9386e","bytes":1557,"category":"equipment","format":"model"}]]', '$[*]' COLUMNS (
  id VARCHAR(32) PATH '$[0]',
  previousManifest JSON PATH '$[1]',
  nextManifest JSON PATH '$[2]'
)) AS source ON BINARY asset.`id` = BINARY source.id
SET asset.`characterManifest` = source.nextManifest, asset.`updatedAt` = CURRENT_TIMESTAMP
WHERE asset.`type` = 'CHARACTER' AND asset.`characterConfig` IS NULL
  AND asset.`characterManifest` = source.previousManifest;
-- Native martial clothing and hand effects preserve existing staff designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('brawler-wrap-tunic', 'Brawler wrap', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJei1ClIyV3OvUJQExAi0bGoIZDF74LqSnHRdp', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmda4hjHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","sha256":"f021dfb7ca244d5943dca64c348b650dc3cb658b6a1d06b41da9015fcb9698f0","bytes":1932,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('flame-fists', 'Hand flames', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmWaexU26OYrIJuNP1pvSyz29edFtKbngjRc', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ15juo46bo95WClq4K0wxZUmJcvThgdVenO3P","sha256":"fbffc2564f12977865de1eaa660e4550915febce703671512b96d2d9be8c68f0","bytes":1222,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
-- Native notched blade preserves existing staff designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('notched-field-blade', 'Notched field blade', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HITgEpnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmrplVq26OYrIJuNP1pvSyz29edFtKbngjRc","sha256":"ca82e7ff065fb167fc1bc01654b71112c7fd4f5669db2da8c9c4d47ed995bd29","bytes":2728,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
-- Native split field coat preserves existing staff designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('split-field-coat', 'Split field coat', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQbyQLZjhzBPya1rwfCIqOTU0cV5xgsMeo3u2', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJR3XVxM0udmODoNtpa0FMcwI4k2Eq7nJhyvjl","sha256":"428b1f15e0fd769be8c3c9b22b01c1cc85a3b853d70196ac0dc7ce4dfd36ec27","bytes":1954,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
-- Native field clothing preserves existing staff designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('edged-field-coat', 'Edged field coat', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtHdEkfUYJDfpFXWm3nrcPluEtIZqyLkaSV1j', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrkDNHhuJPmdY8zI2ptZXAoEj1c6BMKvrQOxS","sha256":"b0fc8e6dc20c0c981633aeb05436c15cdf540390f78296c6e3e91146ff8c831c","bytes":1979,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('loose-field-trousers', 'Loose field trousers', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOlaIHCVHevxIThUauQkGJEBY3D2cPqy8f5sp', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyicavzukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp","sha256":"1c68cde0793ffb272262b3f3eaa4d5627eeadc2fda9d7e24511780198dc44571","bytes":1615,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('long-field-scarf', 'Long scarf tails', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnzjP7bmojJ0EqeDCvBrNmZaXVdY97gSpOWiA', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDAJsffzEwoh0WXMnscL279N8ayVQUCbRzS3p","sha256":"f7ffe5a7ef5a37eda09b61940c5f1c1ed982b2496fefa362318673e76a259734","bytes":1504,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('plated-headband', 'Plated headband', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHzXS6mQvYURJhgs76VZtf9wxpMa13Cq0iOnr', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyhn9ZmukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp","sha256":"9280bb8b56d6ad4851053a31316560314bf1784cd142c9c22863a94796a50827","bytes":1550,"category":"headgear","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
-- Fitted garment and facewear definitions preserve staff-owned references and configuration.
UPDATE `GameAsset` AS asset
JOIN JSON_TABLE('[["mask",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunj7dZhCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8","sha256":"79a8d7f3eaf365614339a40a11a8ec426ed5b46177ef34d8aeee4fe4029b48ab","bytes":1468,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYDI28fOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d","sha256":"9681b8acac85a5a1fcf5d0cf7e92295d1aa01767adbd5ac5ab183da44e3694a1","bytes":1473,"category":"equipment","format":"model"}],["split-field-coat",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJR3XVxM0udmODoNtpa0FMcwI4k2Eq7nJhyvjl","sha256":"428b1f15e0fd769be8c3c9b22b01c1cc85a3b853d70196ac0dc7ce4dfd36ec27","bytes":1954,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeDZgsJyV3OvUJQExAi0bGoIZDF74LqSnHRdp","sha256":"0e17584729f25e996744f35d24a643744adf566dcd4dfd583daa305e43d9d4b2","bytes":1942,"category":"equipment","format":"model"}],["brawler-wrap-tunic",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmda4hjHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","sha256":"f021dfb7ca244d5943dca64c348b650dc3cb658b6a1d06b41da9015fcb9698f0","bytes":1932,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEJ7ibCyLfKL5D7TAFe29bymSaPCIQ846MdzG","sha256":"6631feb752e40936bc9d2b247c90bb52e6d82a708c168d0883e70aae9eb6ed50","bytes":1961,"category":"equipment","format":"model"}]]', '$[*]' COLUMNS (
  id VARCHAR(32) PATH '$[0]',
  previousManifest JSON PATH '$[1]',
  nextManifest JSON PATH '$[2]'
)) AS source ON BINARY asset.`id` = BINARY source.id
SET asset.`characterManifest` = source.nextManifest, asset.`updatedAt` = CURRENT_TIMESTAMP
WHERE asset.`type` = 'CHARACTER' AND asset.`characterConfig` IS NULL
  AND asset.`characterManifest` = source.previousManifest;
-- Native armour and hair preserve existing staff designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('close-segmented-armour', 'Segmented armour', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxETwfRnWZsq9k0Von5rUfP6OgQ2TyptCKHS4', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGgIY5kRfoVrha0LP4mAS5KM7wtiZbUNXJxdC","sha256":"5b742990751bd7b90112e772ba55e3f92a48706058afc833dc51846fc1ad8c59","bytes":1788,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('lapped-hip-guards', 'Lapped hip guards', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaVc2qlWYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQ', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAgSwBrpKeUGyX2kj6u45AOQiSa1zYH0mqZo","sha256":"7010b4a2fb39332b161e2857a3ce45b7cba389dee7c65cbe0da5c1d56f70c423","bytes":1513,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('hair-windswept', 'Windswept hair', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHwDuk5QvYURJhgs76VZtf9wxpMa13Cq0iOnr', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdC9tSwP62PI3ciLaYzgVX8FopBADxSrGmvQl","sha256":"922777cdd79eb2d1991a802a6441608d18eff386d46e055ce9213bdbd8ad5e78","bytes":1273,"category":"hair","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
-- Fitted hair preserves staff-owned references and configuration.
UPDATE `GameAsset` AS asset
JOIN JSON_TABLE('[["hair-flowing",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdwflucP62PI3ciLaYzgVX8FopBADxSrGmvQl","sha256":"ba918a4fa0756edc2140801bada96e04868ce83c3b514038bf4551cd7faa1c4c","bytes":1294,"category":"hair","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDdPcIHzEwoh0WXMnscL279N8ayVQUCbRzS3p","sha256":"858b3c2ae602e02c60e72b195650308ee06dab7ac18745f754b791908558d4d3","bytes":1296,"category":"hair","format":"model"}]]', '$[*]' COLUMNS (
  id VARCHAR(32) PATH '$[0]',
  previousManifest JSON PATH '$[1]',
  nextManifest JSON PATH '$[2]'
)) AS source ON BINARY asset.`id` = BINARY source.id
SET asset.`characterManifest` = source.nextManifest, asset.`updatedAt` = CURRENT_TIMESTAMP
WHERE asset.`type` = 'CHARACTER' AND asset.`characterConfig` IS NULL
  AND asset.`characterManifest` = source.previousManifest;
-- Modular wrap designs preserve staff-owned definitions.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('spiral-scout-wrap', 'Spiral wrap tunic', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAtpNvMoZUC4muiGcQNzjfEndY5y1w20B8hTW', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaxS1X7YYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk","sha256":"d8f5e7bebce5114d7453e190f8438df33a98b230d40d3aba1fcb2751d8ef460e","bytes":1850,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
-- Long-sleeved designs preserve staff-owned definitions.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('long-sleeved-field-wrap', 'Long-sleeved field wrap', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJh5xdOOMfUBdnwAX5LTajlNc4mrgzi0RJtqpM', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJATfsyXoZUC4muiGcQNzjfEndY5y1w20B8hTW","sha256":"fc9ac777d563b0b9c899e8481bc24f2a9de3d8e84984b9bcfd828ba449c3a8f8","bytes":1898,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('long-sleeved-field-coat', 'Long-sleeved field coat', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCYVL6M26OYrIJuNP1pvSyz29edFtKbngjRcA', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3We44p8pYHJX5rdkUTfOKtvu2eGIELmSWqBx","sha256":"5ae961e9e3a1b8f503d8d872cce680c622daaf475f7ebf6777f65058ce6e9883","bytes":1967,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Publish fitted wreck scenery as a new immutable map revision so revision-keyed caches refresh.
-- Exact source placements and revision guards preserve staff edits; archiving follows a successful insert.
INSERT INTO `SectorMap` (`id`, `sector`, `name`, `width`, `height`, `status`, `version`, `sourceHash`, `rawTiledJson`, `normalizedJson`, `publishedAt`, `publishedByUserId`, `createdAt`, `updatedAt`)
SELECT 'WorldSkyglassFitV1', source.`sector`, source.`name`, source.`width`, source.`height`, 'PUBLISHED', 9,
  'a48266eb31a8bbf5662b6f89cffc86c47007aba646360050d949a9d2ac4020b7',
  JSON_SET(source.`rawTiledJson`,
    '$.layers[1].objects[53]', CAST('{"x":608,"y":252,"id":148,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.5},{"name":"offsetX","value":-0.05},{"name":"offsetY","value":0.042265}]}' AS JSON),
    '$.layers[1].objects[137]', CAST('{"x":656,"y":224,"id":232,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.35},{"name":"offsetX","value":0.17},{"name":"offsetY","value":-0.05}]}' AS JSON),
    '$.layers[1].objects[120]', CAST('{"x":848,"y":336,"id":215,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.33},{"name":"offsetX","value":0.22},{"name":"offsetY","value":0.13906}]}' AS JSON),
    '$.layers[1].objects[126]', CAST('{"x":992,"y":364,"id":221,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.32},{"name":"offsetX","value":0.14},{"name":"offsetY","value":-0.082265}]}' AS JSON),
    '$.layers[1].objects[56]', CAST('{"x":704,"y":196,"id":151,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.3},{"name":"offsetX","value":-0.05},{"name":"offsetY","type":"float","value":0}]}' AS JSON),
    '$.layers[1].objects[122]', CAST('{"x":944,"y":392,"id":217,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.27},{"name":"offsetX","value":0.16},{"name":"offsetY","value":-0.072265}]}' AS JSON),
    '$.layers[1].objects[67]', CAST('{"x":32,"y":84,"id":162,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.27},{"name":"offsetX","value":-0.09},{"name":"offsetY","value":0.086795}]}' AS JSON),
    '$.layers[1].objects[125]', CAST('{"x":992,"y":420,"id":220,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.24},{"name":"offsetX","value":-0.09},{"name":"offsetY","value":-0.153975}]}' AS JSON),
    '$.layers[1].objects[129]', CAST('{"x":1040,"y":448,"id":224,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.23},{"name":"offsetX","value":-0.18},{"name":"offsetY","value":-0.14812}]}' AS JSON),
    '$.layers[1].objects[116]', CAST('{"x":896,"y":308,"id":211,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.23},{"name":"offsetX","value":-0.22},{"name":"offsetY","value":-0.150555}]}' AS JSON),
    '$.layers[1].objects[54]', CAST('{"x":608,"y":196,"id":149,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.2},{"name":"offsetX","value":0},{"name":"offsetY","value":0.33812}]}' AS JSON),
    '$.layers[1].objects[135]', CAST('{"x":320,"y":140,"id":230,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.2},{"name":"offsetX","value":0.15},{"name":"offsetY","value":0.16547}]}' AS JSON),
    '$.layers[1].objects[74]', CAST('{"x":464,"y":112,"id":169,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.13},{"name":"offsetX","value":0.03},{"name":"offsetY","value":0.401325}]}' AS JSON),
    '$.layers[1].objects[71]', CAST('{"x":80,"y":112,"id":166,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.12},{"name":"offsetX","value":-0.19},{"name":"offsetY","value":-0.05376}]}' AS JSON),
    '$.layers[1].objects[138]', CAST('{"x":656,"y":280,"id":233,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.1},{"name":"offsetX","value":0.22},{"name":"offsetY","value":-0.18718}]}' AS JSON),
    '$.layers[1].objects[139]', CAST('{"x":656,"y":280,"id":234,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.9},{"name":"offsetX","value":-0.15},{"name":"offsetY","value":-0.23812}]}' AS JSON),
    '$.layers[1].objects[130]', CAST('{"x":1040,"y":448,"id":225,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.69},{"name":"offsetX","value":0.2},{"name":"offsetY","value":-0.231325}]}' AS JSON),
    '$.layers[1].objects[124]', CAST('{"x":944,"y":392,"id":219,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.67},{"name":"offsetX","value":-0.21},{"name":"offsetY","value":0.17}]}' AS JSON),
    '$.layers[1].objects[128]', CAST('{"x":1040,"y":336,"id":223,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.67},{"name":"offsetX","value":-0.24},{"name":"offsetY","value":0.11453}]}' AS JSON),
    '$.layers[1].objects[123]', CAST('{"x":992,"y":364,"id":218,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.59},{"name":"offsetX","value":-0.23},{"name":"offsetY","value":0.16453}]}' AS JSON),
    '$.layers[1].objects[127]', CAST('{"x":992,"y":364,"id":222,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.59},{"name":"offsetX","value":-0.25},{"name":"offsetY","value":-0.15641}]}' AS JSON),
    '$.layers[1].objects[117]', CAST('{"x":848,"y":336,"id":212,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.58},{"name":"offsetX","value":-0.13},{"name":"offsetY","value":-0.14}]}' AS JSON),
    '$.layers[1].objects[121]', CAST('{"x":896,"y":308,"id":216,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.57},{"name":"offsetX","value":-0.08},{"name":"offsetY","value":0.345855}]}' AS JSON),
    '$.layers[1].objects[115]', CAST('{"x":848,"y":280,"id":210,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.57},{"name":"offsetX","value":-0.3},{"name":"offsetY","value":0.02359}]}' AS JSON),
    '$.layers[1].objects[119]', CAST('{"x":944,"y":280,"id":214,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.56},{"name":"offsetX","value":-0.27},{"name":"offsetY","value":0.12453}]}' AS JSON),
    '$.layers[1].objects[132]', CAST('{"x":992,"y":308,"id":227,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.55},{"name":"offsetX","value":0.39},{"name":"offsetY","value":-0.064145}]}' AS JSON),
    '$.layers[1].objects[92]', CAST('{"x":1088,"y":476,"id":187,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.11},{"name":"offsetX","value":0.03},{"name":"offsetY","value":-0.1}]}' AS JSON),
    '$.layers[1].objects[86]', CAST('{"x":1040,"y":448,"id":181,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.35},{"name":"offsetX","value":-0.27},{"name":"offsetY","value":-0.15094}]}' AS JSON),
    '$.layers[1].objects[90]', CAST('{"x":1184,"y":420,"id":185,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":0.984},{"name":"offsetX","value":-0.16},{"name":"offsetY","value":0.23906}]}' AS JSON),
    '$.layers[1].objects[87]', CAST('{"x":1088,"y":420,"id":182,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.31},{"name":"offsetX","value":-0.19},{"name":"offsetY","value":-0.004145}]}' AS JSON),
    '$.layers[1].objects[89]', CAST('{"x":1088,"y":364,"id":184,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.072},{"name":"offsetX","value":0.16},{"name":"offsetY","value":0.08171}]}' AS JSON),
    '$.layers[1].objects[88]', CAST('{"x":1136,"y":392,"id":183,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":0.896},{"name":"offsetX","value":0.26},{"name":"offsetY","value":-0.20188}]}' AS JSON),
    '$.layers[1].objects[85]', CAST('{"x":992,"y":364,"id":180,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.33},{"name":"offsetX","value":0.19},{"name":"offsetY","value":0.295855}]}' AS JSON),
    '$.layers[1].objects[82]', CAST('{"x":944,"y":392,"id":177,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.19},{"name":"offsetX","value":-0.21},{"name":"offsetY","value":-0.033205}]}' AS JSON),
    '$.layers[1].objects[84]', CAST('{"x":1136,"y":336,"id":179,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.056},{"name":"offsetX","value":0.32},{"name":"offsetY","value":0.03624}]}' AS JSON),
    '$.layers[1].objects[83]', CAST('{"x":992,"y":308,"id":178,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.15},{"name":"offsetX","value":0.11},{"name":"offsetY","value":0.334915}]}' AS JSON),
    '$.layers[1].objects[78]', CAST('{"x":944,"y":336,"id":173,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.14},{"name":"offsetX","value":-0.14},{"name":"offsetY","value":0.112265}]}' AS JSON),
    '$.layers[1].objects[81]', CAST('{"x":1040,"y":280,"id":176,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.112},{"name":"offsetX","value":-0.19},{"name":"offsetY","value":-0.040555}]}' AS JSON),
    '$.layers[1].objects[80]', CAST('{"x":944,"y":280,"id":175,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.22},{"name":"offsetX","value":0.31},{"name":"offsetY","value":-0.099615}]}' AS JSON),
    '$.layers[1].objects[79]', CAST('{"x":992,"y":196,"id":174,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.36},{"name":"offsetX","value":0.11},{"name":"offsetY","value":0.429829}]}' AS JSON),
    '$.layers[1].objects[75]', CAST('{"x":368,"y":224,"id":170,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.37},{"name":"offsetX","value":-0.17},{"name":"offsetY","value":0.006795}]}' AS JSON),
    '$.layers[1].objects[72]', CAST('{"x":80,"y":112,"id":167,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.39},{"name":"offsetX","value":0.08},{"name":"offsetY","value":0.41906}]}' AS JSON),
    '$.layers[1].objects[66]', CAST('{"x":32,"y":84,"id":161,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.16},{"name":"offsetX","value":0.1},{"name":"offsetY","value":-0.09094}]}' AS JSON),
    '$.layers[1].objects[65]', CAST('{"x":272,"y":56,"id":160,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.25},{"name":"offsetX","value":-0.36},{"name":"offsetY","value":-0.02}]}' AS JSON)
  ),
  JSON_SET(source.`normalizedJson`,
    '$.objects[53]', CAST('{"id":"148","x":12,"y":4,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":1.5,"offsetX":-0.05,"offsetY":0.042265}' AS JSON),
    '$.objects[137]', CAST('{"id":"232","x":13,"y":3,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":1.35,"offsetX":0.17,"offsetY":-0.05}' AS JSON),
    '$.objects[120]', CAST('{"id":"215","x":17,"y":5,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":1.33,"offsetX":0.22,"offsetY":0.13906}' AS JSON),
    '$.objects[126]', CAST('{"id":"221","x":20,"y":6,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":1.32,"offsetX":0.14,"offsetY":-0.082265}' AS JSON),
    '$.objects[56]', CAST('{"id":"151","x":14,"y":3,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":1.3,"offsetX":-0.05,"offsetY":0}' AS JSON),
    '$.objects[122]', CAST('{"id":"217","x":19,"y":6,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":1.27,"offsetX":0.16,"offsetY":-0.072265}' AS JSON),
    '$.objects[67]', CAST('{"id":"162","x":0,"y":1,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":1.27,"offsetX":-0.09,"offsetY":0.086795}' AS JSON),
    '$.objects[125]', CAST('{"id":"220","x":20,"y":7,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":1.24,"offsetX":-0.09,"offsetY":-0.153975}' AS JSON),
    '$.objects[129]', CAST('{"id":"224","x":21,"y":7,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":1.23,"offsetX":-0.18,"offsetY":-0.14812}' AS JSON),
    '$.objects[116]', CAST('{"id":"211","x":18,"y":5,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":1.23,"offsetX":-0.22,"offsetY":-0.150555}' AS JSON),
    '$.objects[54]', CAST('{"id":"149","x":12,"y":3,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":1.2,"offsetX":0,"offsetY":0.33812}' AS JSON),
    '$.objects[135]', CAST('{"id":"230","x":6,"y":2,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":1.2,"offsetX":0.15,"offsetY":0.16547}' AS JSON),
    '$.objects[74]', CAST('{"id":"169","x":9,"y":1,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":1.13,"offsetX":0.03,"offsetY":0.401325}' AS JSON),
    '$.objects[71]', CAST('{"id":"166","x":1,"y":1,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":1.12,"offsetX":-0.19,"offsetY":-0.05376}' AS JSON),
    '$.objects[138]', CAST('{"id":"233","x":13,"y":4,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":1.1,"offsetX":0.22,"offsetY":-0.18718}' AS JSON),
    '$.objects[139]', CAST('{"id":"234","x":13,"y":4,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":0.9,"offsetX":-0.15,"offsetY":-0.23812}' AS JSON),
    '$.objects[130]', CAST('{"id":"225","x":21,"y":7,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":0.69,"offsetX":0.2,"offsetY":-0.231325}' AS JSON),
    '$.objects[124]', CAST('{"id":"219","x":19,"y":6,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":0.67,"offsetX":-0.21,"offsetY":0.17}' AS JSON),
    '$.objects[128]', CAST('{"id":"223","x":21,"y":5,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":0.67,"offsetX":-0.24,"offsetY":0.11453}' AS JSON),
    '$.objects[123]', CAST('{"id":"218","x":20,"y":6,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":0.59,"offsetX":-0.23,"offsetY":0.16453}' AS JSON),
    '$.objects[127]', CAST('{"id":"222","x":20,"y":6,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":0.59,"offsetX":-0.25,"offsetY":-0.15641}' AS JSON),
    '$.objects[117]', CAST('{"id":"212","x":17,"y":5,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":0.58,"offsetX":-0.13,"offsetY":-0.14}' AS JSON),
    '$.objects[121]', CAST('{"id":"216","x":18,"y":5,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":0.57,"offsetX":-0.08,"offsetY":0.345855}' AS JSON),
    '$.objects[115]', CAST('{"id":"210","x":17,"y":4,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":0.57,"offsetX":-0.3,"offsetY":0.02359}' AS JSON),
    '$.objects[119]', CAST('{"id":"214","x":19,"y":4,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":0.56,"offsetX":-0.27,"offsetY":0.12453}' AS JSON),
    '$.objects[132]', CAST('{"id":"227","x":20,"y":5,"type":"decoration","assetKey":"wreck.skyglass.cargo","scale":0.55,"offsetX":0.39,"offsetY":-0.064145}' AS JSON),
    '$.objects[92]', CAST('{"id":"187","x":22,"y":8,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.11,"offsetX":0.03,"offsetY":-0.1}' AS JSON),
    '$.objects[86]', CAST('{"id":"181","x":21,"y":7,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.35,"offsetX":-0.27,"offsetY":-0.15094}' AS JSON),
    '$.objects[90]', CAST('{"id":"185","x":24,"y":7,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":0.984,"offsetX":-0.16,"offsetY":0.23906}' AS JSON),
    '$.objects[87]', CAST('{"id":"182","x":22,"y":7,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.31,"offsetX":-0.19,"offsetY":-0.004145}' AS JSON),
    '$.objects[89]', CAST('{"id":"184","x":22,"y":6,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.072,"offsetX":0.16,"offsetY":0.08171}' AS JSON),
    '$.objects[88]', CAST('{"id":"183","x":23,"y":6,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":0.896,"offsetX":0.26,"offsetY":-0.20188}' AS JSON),
    '$.objects[85]', CAST('{"id":"180","x":20,"y":6,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.33,"offsetX":0.19,"offsetY":0.295855}' AS JSON),
    '$.objects[82]', CAST('{"id":"177","x":19,"y":6,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.19,"offsetX":-0.21,"offsetY":-0.033205}' AS JSON),
    '$.objects[84]', CAST('{"id":"179","x":23,"y":5,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.056,"offsetX":0.32,"offsetY":0.03624}' AS JSON),
    '$.objects[83]', CAST('{"id":"178","x":20,"y":5,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.15,"offsetX":0.11,"offsetY":0.334915}' AS JSON),
    '$.objects[78]', CAST('{"id":"173","x":19,"y":5,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.14,"offsetX":-0.14,"offsetY":0.112265}' AS JSON),
    '$.objects[81]', CAST('{"id":"176","x":21,"y":4,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.112,"offsetX":-0.19,"offsetY":-0.040555}' AS JSON),
    '$.objects[80]', CAST('{"id":"175","x":19,"y":4,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.22,"offsetX":0.31,"offsetY":-0.099615}' AS JSON),
    '$.objects[79]', CAST('{"id":"174","x":20,"y":3,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.36,"offsetX":0.11,"offsetY":0.429829}' AS JSON),
    '$.objects[75]', CAST('{"id":"170","x":7,"y":3,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.37,"offsetX":-0.17,"offsetY":0.006795}' AS JSON),
    '$.objects[72]', CAST('{"id":"167","x":1,"y":1,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.39,"offsetX":0.08,"offsetY":0.41906}' AS JSON),
    '$.objects[66]', CAST('{"id":"161","x":0,"y":1,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.16,"offsetX":0.1,"offsetY":-0.09094}' AS JSON),
    '$.objects[65]', CAST('{"id":"160","x":5,"y":0,"type":"decoration","assetKey":"wreck.skyglass.planks","scale":1.25,"offsetX":-0.36,"offsetY":-0.02}' AS JSON),
    '$.metadata', CAST('{"importedAt":"2026-12-09T04:33:51.090Z","source":"tiled","sourceHash":"a48266eb31a8bbf5662b6f89cffc86c47007aba646360050d949a9d2ac4020b7","tiledVersion":"1.10"}' AS JSON)
  ),
  CURRENT_TIMESTAMP(3), source.`publishedByUserId`, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
FROM `SectorMap` AS source
WHERE source.`id` = 'RJl-uOXFYoHlxcgkptJF3' AND source.`sector` = 210
  AND source.`status` = 'PUBLISHED' AND source.`version` = 8
  AND source.`sourceHash` = '5885bdf64db8d6304bb156113f3c8bc7f9f278a87dfdbc95254557aa15dd6bb8'
  AND NOT EXISTS (SELECT 1 FROM `SectorMap` AS newer WHERE newer.`sector` = 210 AND newer.`version` > 8)
  AND NOT EXISTS (SELECT 1 FROM `SectorMap` AS existing WHERE existing.`id` = 'WorldSkyglassFitV1')
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[53]') = CAST('{"x":608,"y":252,"id":148,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.5},{"name":"offsetX","value":-0.2},{"name":"offsetY","value":0.1}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[53]') = CAST('{"x":12,"y":4,"id":"148","type":"decoration","scale":1.5,"offsetX":-0.2,"offsetY":0.1,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[137]') = CAST('{"x":656,"y":224,"id":232,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.35},{"name":"offsetX","value":0.22},{"name":"offsetY","value":-0.05}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[137]') = CAST('{"x":13,"y":3,"id":"232","type":"decoration","scale":1.35,"offsetX":0.22,"offsetY":-0.05,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[120]') = CAST('{"x":896,"y":364,"id":215,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.33},{"name":"offsetX","value":0.07},{"name":"offsetY","value":-0.13}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[120]') = CAST('{"x":18,"y":6,"id":"215","type":"decoration","scale":1.33,"offsetX":0.07,"offsetY":-0.13,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[126]') = CAST('{"x":992,"y":364,"id":221,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.32},{"name":"offsetX","value":0.29},{"name":"offsetY","value":-0.14}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[126]') = CAST('{"x":20,"y":6,"id":"221","type":"decoration","scale":1.32,"offsetX":0.29,"offsetY":-0.14,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[56]') = CAST('{"x":704,"y":196,"id":151,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.3},{"name":"offsetX","value":-0.1}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[56]') = CAST('{"x":14,"y":3,"id":"151","type":"decoration","scale":1.3,"offsetX":-0.1,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[122]') = CAST('{"x":944,"y":392,"id":217,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.27},{"name":"offsetX","value":0.31},{"name":"offsetY","value":-0.13}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[122]') = CAST('{"x":19,"y":6,"id":"217","type":"decoration","scale":1.27,"offsetX":0.31,"offsetY":-0.13,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[67]') = CAST('{"x":32,"y":84,"id":162,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.27},{"name":"offsetX","value":-0.24},{"name":"offsetY","value":0.26}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[67]') = CAST('{"x":0,"y":1,"id":"162","type":"decoration","scale":1.27,"offsetX":-0.24,"offsetY":0.26,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[125]') = CAST('{"x":992,"y":364,"id":220,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.24},{"name":"offsetX","value":-0.34},{"name":"offsetY","value":-0.02}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[125]') = CAST('{"x":20,"y":6,"id":"220","type":"decoration","scale":1.24,"offsetX":-0.34,"offsetY":-0.02,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[129]') = CAST('{"x":992,"y":420,"id":224,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.23},{"name":"offsetX","value":0.07},{"name":"offsetY","value":-0.11}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[129]') = CAST('{"x":20,"y":7,"id":"224","type":"decoration","scale":1.23,"offsetX":0.07,"offsetY":-0.11,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[116]') = CAST('{"x":848,"y":336,"id":211,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.23},{"name":"offsetX","value":-0.22},{"name":"offsetY","value":0.1}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[116]') = CAST('{"x":17,"y":5,"id":"211","type":"decoration","scale":1.23,"offsetX":-0.22,"offsetY":0.1,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[54]') = CAST('{"x":608,"y":252,"id":149,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.2},{"name":"offsetX","value":0.25},{"name":"offsetY","value":-0.2}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[54]') = CAST('{"x":12,"y":4,"id":"149","type":"decoration","scale":1.2,"offsetX":0.25,"offsetY":-0.2,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[135]') = CAST('{"x":320,"y":140,"id":230,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.2},{"name":"offsetX","value":0.1},{"name":"offsetY","value":0.05}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[135]') = CAST('{"x":6,"y":2,"id":"230","type":"decoration","scale":1.2,"offsetX":0.1,"offsetY":0.05,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[74]') = CAST('{"x":464,"y":168,"id":169,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.13},{"name":"offsetX","value":0.08},{"name":"offsetY","value":-0.31}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[74]') = CAST('{"x":9,"y":2,"id":"169","type":"decoration","scale":1.13,"offsetX":0.08,"offsetY":-0.31,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[71]') = CAST('{"x":80,"y":168,"id":166,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.12},{"name":"offsetX","value":-0.04},{"name":"offsetY","value":-0.13}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[71]') = CAST('{"x":1,"y":2,"id":"166","type":"decoration","scale":1.12,"offsetX":-0.04,"offsetY":-0.13,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[138]') = CAST('{"x":656,"y":224,"id":233,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":1.1},{"name":"offsetX","value":0.32},{"name":"offsetY","value":0.12}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[138]') = CAST('{"x":13,"y":3,"id":"233","type":"decoration","scale":1.1,"offsetX":0.32,"offsetY":0.12,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[139]') = CAST('{"x":656,"y":224,"id":234,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.9},{"name":"offsetX","value":0.2},{"name":"offsetY","value":0.3}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[139]') = CAST('{"x":13,"y":3,"id":"234","type":"decoration","scale":0.9,"offsetX":0.2,"offsetY":0.3,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[130]') = CAST('{"x":992,"y":420,"id":225,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.69},{"name":"offsetX","value":0.1},{"name":"offsetY","value":-0.02}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[130]') = CAST('{"x":20,"y":7,"id":"225","type":"decoration","scale":0.69,"offsetX":0.1,"offsetY":-0.02,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[124]') = CAST('{"x":944,"y":392,"id":219,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.67},{"name":"offsetX","value":-0.01},{"name":"offsetY","value":0.17}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[124]') = CAST('{"x":19,"y":6,"id":"219","type":"decoration","scale":0.67,"offsetX":-0.01,"offsetY":0.17,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[128]') = CAST('{"x":992,"y":364,"id":223,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.67},{"name":"offsetX","value":0.16},{"name":"offsetY","value":-0.27}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[128]') = CAST('{"x":20,"y":6,"id":"223","type":"decoration","scale":0.67,"offsetX":0.16,"offsetY":-0.27,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[123]') = CAST('{"x":944,"y":392,"id":218,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.59},{"name":"offsetX","value":0.17},{"name":"offsetY","value":-0.22}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[123]') = CAST('{"x":19,"y":6,"id":"218","type":"decoration","scale":0.59,"offsetX":0.17,"offsetY":-0.22,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[127]') = CAST('{"x":992,"y":364,"id":222,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.59},{"name":"offsetX","value":-0.05},{"name":"offsetY","value":0.19}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[127]') = CAST('{"x":20,"y":6,"id":"222","type":"decoration","scale":0.59,"offsetX":-0.05,"offsetY":0.19,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[117]') = CAST('{"x":848,"y":336,"id":212,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.58},{"name":"offsetX","value":-0.08},{"name":"offsetY","value":-0.14}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[117]') = CAST('{"x":17,"y":5,"id":"212","type":"decoration","scale":0.58,"offsetX":-0.08,"offsetY":-0.14,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[121]') = CAST('{"x":896,"y":364,"id":216,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.57},{"name":"offsetX","value":-0.08},{"name":"offsetY","value":-0.25}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[121]') = CAST('{"x":18,"y":6,"id":"216","type":"decoration","scale":0.57,"offsetX":-0.08,"offsetY":-0.25,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[115]') = CAST('{"x":800,"y":308,"id":210,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.57},{"name":"offsetX","value":0.35},{"name":"offsetY","value":-0.13}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[115]') = CAST('{"x":16,"y":5,"id":"210","type":"decoration","scale":0.57,"offsetX":0.35,"offsetY":-0.13,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[119]') = CAST('{"x":896,"y":308,"id":214,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.56},{"name":"offsetX","value":0.33},{"name":"offsetY","value":-0.26}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[119]') = CAST('{"x":18,"y":5,"id":"214","type":"decoration","scale":0.56,"offsetX":0.33,"offsetY":-0.26,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[132]') = CAST('{"x":1040,"y":336,"id":227,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.cargo"},{"name":"scale","value":0.55},{"name":"offsetX","value":-0.36},{"name":"offsetY","value":-0.16}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[132]') = CAST('{"x":21,"y":5,"id":"227","type":"decoration","scale":0.55,"offsetX":-0.36,"offsetY":-0.16,"assetKey":"wreck.skyglass.cargo"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[92]') = CAST('{"x":1088,"y":476,"id":187,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.11},{"name":"offsetX","value":0.08},{"name":"offsetY","value":-0.1}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[92]') = CAST('{"x":22,"y":8,"id":"187","type":"decoration","scale":1.11,"offsetX":0.08,"offsetY":-0.1,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[86]') = CAST('{"x":1040,"y":448,"id":181,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.35},{"name":"offsetX","value":0.03},{"name":"offsetY","value":0.08}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[86]') = CAST('{"x":21,"y":7,"id":"181","type":"decoration","scale":1.35,"offsetX":0.03,"offsetY":0.08,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[90]') = CAST('{"x":1136,"y":448,"id":185,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.23},{"name":"offsetX","value":0.09},{"name":"offsetY","value":-0.03}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[90]') = CAST('{"x":23,"y":7,"id":"185","type":"decoration","scale":1.23,"offsetX":0.09,"offsetY":-0.03,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[87]') = CAST('{"x":1040,"y":448,"id":182,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.31},{"name":"offsetX","value":0.31},{"name":"offsetY","value":-0.1}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[87]') = CAST('{"x":21,"y":7,"id":"182","type":"decoration","scale":1.31,"offsetX":0.31,"offsetY":-0.1,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[89]') = CAST('{"x":1088,"y":420,"id":184,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.34},{"name":"offsetX","value":0.16},{"name":"offsetY","value":-0.11}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[89]') = CAST('{"x":22,"y":7,"id":"184","type":"decoration","scale":1.34,"offsetX":0.16,"offsetY":-0.11,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[88]') = CAST('{"x":1088,"y":420,"id":183,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.12},{"name":"offsetX","value":0.06},{"name":"offsetY","value":-0.24}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[88]') = CAST('{"x":22,"y":7,"id":"183","type":"decoration","scale":1.12,"offsetX":0.06,"offsetY":-0.24,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[85]') = CAST('{"x":992,"y":420,"id":180,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.33},{"name":"offsetX","value":0.39},{"name":"offsetY","value":-0.3}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[85]') = CAST('{"x":20,"y":7,"id":"180","type":"decoration","scale":1.33,"offsetX":0.39,"offsetY":-0.3,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[82]') = CAST('{"x":944,"y":392,"id":177,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.19},{"name":"offsetX","value":-0.31},{"name":"offsetY","value":0.14}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[82]') = CAST('{"x":19,"y":6,"id":"177","type":"decoration","scale":1.19,"offsetX":-0.31,"offsetY":0.14,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[84]') = CAST('{"x":1136,"y":392,"id":179,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.32},{"name":"offsetX","value":-0.03},{"name":"offsetY","value":-0.04}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[84]') = CAST('{"x":23,"y":6,"id":"179","type":"decoration","scale":1.32,"offsetX":-0.03,"offsetY":-0.04,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[83]') = CAST('{"x":992,"y":364,"id":178,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.15},{"name":"offsetX","value":0.11},{"name":"offsetY","value":-0.03}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[83]') = CAST('{"x":20,"y":6,"id":"178","type":"decoration","scale":1.15,"offsetX":0.11,"offsetY":-0.03,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[78]') = CAST('{"x":944,"y":336,"id":173,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.14},{"name":"offsetX","value":-0.19},{"name":"offsetY","value":0.17}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[78]') = CAST('{"x":19,"y":5,"id":"173","type":"decoration","scale":1.14,"offsetX":-0.19,"offsetY":0.17,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[81]') = CAST('{"x":1040,"y":336,"id":176,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.39},{"name":"offsetX","value":-0.19},{"name":"offsetY","value":-0.29}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[81]') = CAST('{"x":21,"y":5,"id":"176","type":"decoration","scale":1.39,"offsetX":-0.19,"offsetY":-0.29,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[80]') = CAST('{"x":992,"y":308,"id":175,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.22},{"name":"offsetX","value":-0.29},{"name":"offsetY","value":-0.08}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[80]') = CAST('{"x":20,"y":5,"id":"175","type":"decoration","scale":1.22,"offsetX":-0.29,"offsetY":-0.08,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[79]') = CAST('{"x":992,"y":308,"id":174,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.36},{"name":"offsetX","value":0.11},{"name":"offsetY","value":-0.3}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[79]') = CAST('{"x":20,"y":5,"id":"174","type":"decoration","scale":1.36,"offsetX":0.11,"offsetY":-0.3,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[75]') = CAST('{"x":368,"y":224,"id":170,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.37},{"name":"offsetX","value":0.03},{"name":"offsetY","value":0.18}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[75]') = CAST('{"x":7,"y":3,"id":"170","type":"decoration","scale":1.37,"offsetX":0.03,"offsetY":0.18,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[72]') = CAST('{"x":80,"y":168,"id":167,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.39},{"name":"offsetX","value":-0.27},{"name":"offsetY","value":-0.35}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[72]') = CAST('{"x":1,"y":2,"id":"167","type":"decoration","scale":1.39,"offsetX":-0.27,"offsetY":-0.35,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[66]') = CAST('{"x":32,"y":84,"id":161,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.16},{"name":"offsetX","value":-0.1},{"name":"offsetY","value":0.14}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[66]') = CAST('{"x":0,"y":1,"id":"161","type":"decoration","scale":1.16,"offsetX":-0.1,"offsetY":0.14,"assetKey":"wreck.skyglass.planks"}' AS JSON)
  AND JSON_EXTRACT(source.`rawTiledJson`, '$.layers[1].objects[65]') = CAST('{"x":272,"y":56,"id":160,"type":"decoration","properties":[{"name":"assetKey","value":"wreck.skyglass.planks"},{"name":"scale","value":1.25},{"name":"offsetX","value":-0.01},{"name":"offsetY","value":-0.02}]}' AS JSON)
  AND JSON_EXTRACT(source.`normalizedJson`, '$.objects[65]') = CAST('{"x":5,"y":0,"id":"160","type":"decoration","scale":1.25,"offsetX":-0.01,"offsetY":-0.02,"assetKey":"wreck.skyglass.planks"}' AS JSON);

UPDATE `SectorMap` AS prior
INNER JOIN `SectorMap` AS fitted ON fitted.`id` = 'WorldSkyglassFitV1'
  AND fitted.`sector` = 210 AND fitted.`version` = 9 AND fitted.`status` = 'PUBLISHED'
  AND fitted.`sourceHash` = 'a48266eb31a8bbf5662b6f89cffc86c47007aba646360050d949a9d2ac4020b7'
SET prior.`status` = 'ARCHIVED', prior.`updatedAt` = CURRENT_TIMESTAMP(3)
WHERE prior.`id` = 'RJl-uOXFYoHlxcgkptJF3' AND prior.`sector` = 210
  AND prior.`version` = 8 AND prior.`status` = 'PUBLISHED'
  AND prior.`sourceHash` = '5885bdf64db8d6304bb156113f3c8bc7f9f278a87dfdbc95254557aa15dd6bb8';

-- Modular equipment definitions preserve staff-owned entries.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('open-field-vest', 'Open field vest', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGtFMukRfoVrha0LP4mAS5KM7wtiZbUNXJxdC', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJErmeNDLfKL5D7TAFe29bymSaPCIQ846MdzGg","sha256":"f228467c2f8b3a9c7c9530d987a98bec33d98cff6de7e9d4e54b256fb3f11e2b","bytes":1716,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('crystal-fists', 'Crystal fists', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2P6bX4nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6PwNS4DfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","sha256":"4048b162e213f287a3eeb47c4e2bf2157a2aa373b18900a371051fd03b57a84c","bytes":1306,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Hair and accessory definitions preserve staff-owned entries.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('hair-high-spikes', 'Swept spikes', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJF0SXg45G2iOewJtjGzvNcmEX3TBnoSfMDZPH', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuuBFelCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","sha256":"9241b3cdbd293be0b7dca6e1336e2c9e8ffd975880564dfa766c36d89672e734","bytes":1334,"category":"hair","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('hanging-side-sash', 'Hanging side sash', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ20e7EKnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIvqbhemxfOewksxBoS1HQCihpL7c42Ky9uUF","sha256":"6888f88029e157ba0d54987151bcbf7117a5b091cb2208a8ce22019f8102b29a","bytes":1470,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Garment and back-mounted equipment definitions preserve staff-owned entries.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('single-shoulder-wrap', 'Single-shoulder wrap', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJudbydACyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5n2RCr797jl4ubX8xrRqTZasyMp2WA5eLGUP","sha256":"0d292414267109a5d647eeed21fb48c3d3d8954d13f98e72601d2da60083600d","bytes":1836,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('back-mounted-staff', 'Back-mounted staff', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvnjirXEmSnXwslYEpV1yOeNL8gMtqhjPdf36', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz3AywOemvaQu94EYJs8HpxVzofny6iPtbgCZ","sha256":"fdb41ec48436272629d917fcb8d8c0c4eaac03288ece19b334d6971732153be8","bytes":1182,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Sleeveless garment and arm marking definitions preserve staff-owned entries.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('fitted-tank-top', 'Fitted tank top', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbZaD8nDAtYUndMi56GkX19q0A4PzyeIloBrE', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJowQtgHZ9MPZpHJ7VliuEWDfATdxhv62SXnm4","sha256":"a3a7af7406606e724d33378eb778d547d1b86daa6a109fec4eb54c0082dd38ec","bytes":1686,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('spiral-arm-ink', 'Spiral arm ink', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnyONzimojJ0EqeDCvBrNmZaXVdY97gSpOWiA', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg33RrxNcU9cpECTimBdjaqbNn7vQsxGR1wLk","sha256":"1a5b3842af698c62c257d75fa491b2929e567ecca61cc50597215c3162f85173","bytes":1579,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Layered shoulder armour and low scarf definitions preserve staff-owned entries.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('left-lapped-pauldron', 'Left lapped pauldron', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQhAoucjhzBPya1rwfCIqOTU0cV5xgsMeo3u2', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOazjTfVHevxIThUauQkGJEBY3D2cPqy8f5sp","sha256":"a43cadd8a1c9c56e2389000ee7286b4300b8d918d24e6d8ab7aef9e9a63ac4d5","bytes":1323,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('low-neck-wrap', 'Low neck wrap', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvtmp19EmSnXwslYEpV1yOeNL8gMtqhjPdf36', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUwQUQJILCIhwPniJ69VxpvAbTDWkOyGzS8rM","sha256":"00014f840b39c2371de3b9def6314c7847e367f60ca8af31fcee814f2f3a9658","bytes":1479,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Shared physical-hand melee motions and garment bakes preserve staff-owned definitions.
UPDATE `GameAsset` AS asset
JOIN JSON_TABLE('[["brawler-wrap-tunic",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEJ7ibCyLfKL5D7TAFe29bymSaPCIQ846MdzG","sha256":"6631feb752e40936bc9d2b247c90bb52e6d82a708c168d0883e70aae9eb6ed50","bytes":1961,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnMqgT5mojJ0EqeDCvBrNmZaXVdY97gSpOWiA","sha256":"033e60c2763031b8f482f841e2905f50df2611f6683b5e5df4aeeb3a16dfe771","bytes":1959,"category":"equipment","format":"model"}],["edged-field-coat",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrkDNHhuJPmdY8zI2ptZXAoEj1c6BMKvrQOxS","sha256":"b0fc8e6dc20c0c981633aeb05436c15cdf540390f78296c6e3e91146ff8c831c","bytes":1979,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJo2uEHoZ9MPZpHJ7VliuEWDfATdxhv62SXnm4","sha256":"8ca2dcd94a20731075a725dafdb298f402a0c24b5d51a143c59695a1a65ba2eb","bytes":1950,"category":"equipment","format":"model"}],["hanging-side-sash",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIvqbhemxfOewksxBoS1HQCihpL7c42Ky9uUF","sha256":"6888f88029e157ba0d54987151bcbf7117a5b091cb2208a8ce22019f8102b29a","bytes":1470,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbUox1NAtYUndMi56GkX19q0A4PzyeIloBrEa","sha256":"54e90a324ce915d47d16523bbc964e0749880a5b07892c2263db236d8fd080a2","bytes":1467,"category":"equipment","format":"model"}],["lapped-hip-guards",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAgSwBrpKeUGyX2kj6u45AOQiSa1zYH0mqZo","sha256":"7010b4a2fb39332b161e2857a3ce45b7cba389dee7c65cbe0da5c1d56f70c423","bytes":1513,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrIWEU6huJPmdY8zI2ptZXAoEj1c6BMKvrQOx","sha256":"d413dfe01295aa2002f9a4d3163bdc328926a1a2c06cd891bc245c94525a329b","bytes":1534,"category":"equipment","format":"model"}],["long-field-scarf",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDAJsffzEwoh0WXMnscL279N8ayVQUCbRzS3p","sha256":"f7ffe5a7ef5a37eda09b61940c5f1c1ed982b2496fefa362318673e76a259734","bytes":1504,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJun4pgeYCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8","sha256":"4acb0cbbb4e4934d2c056b058be6f7bc6782b406a84c6879013e04a65b6479b1","bytes":1512,"category":"equipment","format":"model"}],["long-sleeved-field-coat",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3We44p8pYHJX5rdkUTfOKtvu2eGIELmSWqBx","sha256":"5ae961e9e3a1b8f503d8d872cce680c622daaf475f7ebf6777f65058ce6e9883","bytes":1967,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJW57JLNvszvj71yaSYC0MDOmbko5q9JAGuLHf","sha256":"4a5ae1ec3b0a006ebac03df3eea5ac233ef03ecee8524d2bce692b779f7fb31c","bytes":1942,"category":"equipment","format":"model"}],["long-sleeved-field-wrap",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJATfsyXoZUC4muiGcQNzjfEndY5y1w20B8hTW","sha256":"fc9ac777d563b0b9c899e8481bc24f2a9de3d8e84984b9bcfd828ba449c3a8f8","bytes":1898,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVRzKYVUF2veAXohUuE59nTQHRJIYjtiG18aF","sha256":"ace991e193dec96668504221f0c0edcf8d307f1683096c372606bd0da4670d04","bytes":1897,"category":"equipment","format":"model"}],["marsh-wrap-tunic",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJD5nkrdzEwoh0WXMnscL279N8ayVQUCbRzS3p","sha256":"0eeccb07b5f2c7855d3682e2f69e1799493f49d492da63976bba1d2e41da6f42","bytes":2083,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlTmtuYrWYxAsuC7ofQn9pM45OD0ERqkdBXJU","sha256":"ba78c25d5db38f200050620c384e031b4a66200d71b7ec67f91076100fbd1683","bytes":2059,"category":"equipment","format":"model"}],["ragged-wrap-tunic",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2iUcxlnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","sha256":"83ffc4c19ea2454deab442011eee09cecdc43303a412a4b27995e36e3f05dfe0","bytes":1948,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc93PHxSnxBpQqGNDcTHbLmYz8uXAl3oa54ti","sha256":"b467b90a673a53bf92116f78fbac6223c97fac5f8a13f22c82c1e59a74e1aabd","bytes":1938,"category":"equipment","format":"model"}],["river-braid",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJI48oGuxfOewksxBoS1HQCihpL7c42Ky9uUFv","sha256":"667df58902e1cf0390f4410a2d279d07fe07b1473bd390fd1821cba1bc255ac0","bytes":1301,"category":"hair","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpcLIMIbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","sha256":"edb490eee428ec23e5f850cc7ca49a0df2af9e9d5fccd6e67eb0e6a92ee6d561","bytes":1275,"category":"hair","format":"model"}],["river-wrap-tunic",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvmfgChEmSnXwslYEpV1yOeNL8gMtqhjPdf36","sha256":"55d5400866f4e558f67c8e9cdfe7bb0199bc574c4d37fa1ac0192887ad852708","bytes":1848,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDNQxWEzEwoh0WXMnscL279N8ayVQUCbRzS3p","sha256":"2d5f3351a2cf82a1d09358b275df9cc6b27d0c5ba001b0eab04910fd61386014","bytes":1842,"category":"equipment","format":"model"}],["segmented-field-vest",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg2EhUFcU9cpECTimBdjaqbNn7vQsxGR1wLk4","sha256":"f01993ac070259b7cda63d60c0f89b038bc639795b1a1071e5496b8d232eaf7b","bytes":1521,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWhiIsgvszvj71yaSYC0MDOmbko5q9JAGuLHf","sha256":"b7178911989c29f75e9579c1dea0fc75ec090b942305bf37b0543c4dd9bb07cb","bytes":1527,"category":"equipment","format":"model"}],["single-shoulder-wrap",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5n2RCr797jl4ubX8xrRqTZasyMp2WA5eLGUP","sha256":"0d292414267109a5d647eeed21fb48c3d3d8954d13f98e72601d2da60083600d","bytes":1836,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtj9LFXUYJDfpFXWm3nrcPluEtIZqyLkaSV1j","sha256":"63487cc4f278adea537c9b5df4d32cc60285d36ff8312a97ed5bb59e12fddc95","bytes":1812,"category":"equipment","format":"model"}],["spiral-scout-wrap",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaxS1X7YYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk","sha256":"d8f5e7bebce5114d7453e190f8438df33a98b230d40d3aba1fcb2751d8ef460e","bytes":1850,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeUm7SgyV3OvUJQExAi0bGoIZDF74LqSnHRdp","sha256":"8f8049645a1cff5d46db9908dc307e0544f71c69d42677efeb1c76a31f8a2d5a","bytes":1865,"category":"equipment","format":"model"}],["split-field-coat",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeDZgsJyV3OvUJQExAi0bGoIZDF74LqSnHRdp","sha256":"0e17584729f25e996744f35d24a643744adf566dcd4dfd583daa305e43d9d4b2","bytes":1942,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8CUqUQkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","sha256":"79bc12a40288e4edf5ac9234533aa2480e453f85a66ee01f4ed45219f35332c7","bytes":1971,"category":"equipment","format":"model"}],["wind-mantle",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmaEF1LHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","sha256":"a613a4def1b722986832b5f115d3556e32c316306662665c2a1c90bb21a9386e","bytes":1557,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4hiK4vAlYIif5CL8BKvMsOh2ZnmS7yHt0jTD","sha256":"85f63da1fe59fb4bdb64d73784cd45680badb552ad4dbc3cd6511d5c5adba10c","bytes":1575,"category":"equipment","format":"model"}],["field-armguards",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ07YXhkgrYldRWJcD6vE10SjNsXHeA9pVMfQi","sha256":"ab8251fea5515010e40705ddc4d5c8ad84ecf4f5cedc4b5b6c699b62b10461a4","bytes":1191,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJedvzI4yV3OvUJQExAi0bGoIZDF74LqSnHRdp","sha256":"3dd2a47c6c1f8227daa8e162c20fe68b65ae3081a81deeac6fb9d6f9a671b5f3","bytes":1204,"category":"equipment","format":"model"}]]', '$[*]' COLUMNS (
  id VARCHAR(32) PATH '$[0]',
  previousManifest JSON PATH '$[1]',
  nextManifest JSON PATH '$[2]'
)) AS source ON BINARY asset.`id` = BINARY source.id
SET asset.`characterManifest` = source.nextManifest, asset.`updatedAt` = CURRENT_TIMESTAMP
WHERE asset.`type` = 'CHARACTER' AND asset.`characterConfig` IS NULL
  AND asset.`characterManifest` = source.previousManifest;
-- Held club and wrapped calf assemblies preserve existing staff designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('studded-war-club', 'Studded war club', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDja37czEwoh0WXMnscL279N8ayVQUCbRzS3p', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuJW6SSCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","sha256":"a7c40573627e78e265f2e20eb2066db87b9e57f1e1b8e64e2a5e298fe19e31e8","bytes":7703,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('bound-shin-guards', 'Wrapped shin guards', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCU9iRP26OYrIJuNP1pvSyz29edFtKbngjRcA', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpxuprQbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","sha256":"ac149b0081cd2563510e3ad17a81596153ef4db9fa282e3667f5928703f0ac99","bytes":1443,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Independent fitted chest plates retain staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('diagonal-field-cuirass', 'Diagonal field cuirass', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHGku9QvYURJhgs76VZtf9wxpMa13Cq0iOnrA', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUVbgoPILCIhwPniJ69VxpvAbTDWkOyGzS8rM","sha256":"21d8df7aa8b8be0821150a4749df6307188017388b4effb21af3dd94125d0164","bytes":1691,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Fitted forearm plates retain staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('wrapped-forearm-plates', 'Wrapped forearm plates', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeerIKTyV3OvUJQExAi0bGoIZDF74LqSnHRdp', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2dfgiInMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","sha256":"37077014c92149055b0faee38ac3bc7db22d4660669f34cf16691896e143694c","bytes":1236,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Lapped waist plates retain staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('hinged-field-tassets', 'Lapped waist plates', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjrrFdtt4XzPI8f1v96qBot0Q3wsUp2nxu7SM', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeRT951yV3OvUJQExAi0bGoIZDF74LqSnHRdp","sha256":"8ddb1f5e7fa26d16f5c2009e122a6dc70bebc042c61c72eeebfc3f4618e722fe","bytes":1377,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Grounded armour and trouser definitions retain exact staff-owned references.
UPDATE `GameAsset` AS asset
JOIN JSON_TABLE('[["shoulders-4844969b1d",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWLXlmrMvszvj71yaSYC0MDOmbko5q9JAGuLH","sha256":"e9eb0c97b3a4062c82adf2dceabb7f8d786a0e1a0bd4a827f90c179c5b3457f6","bytes":1561,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTXp20jA5IU29dZYJPoOKSh5vmlqatMub3Eig","sha256":"f3de8007d3483e2a82d60616878badff1320b261bb834f282c957aa72d0b6150","bytes":1576,"category":"equipment","format":"model"}],["trousers-dc67cb83f6",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIbjnJnxfOewksxBoS1HQCihpL7c42Ky9uUFv","sha256":"fb3d4dedbaa295410b7ec87b1c0ba74af462b4f9f78707281fc36eff8b28c8c2","bytes":1587,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhfnyKLMfUBdnwAX5LTajlNc4mrgzi0RJtqpM","sha256":"873d8d61c6d4742b62d4ab4022980927fc3ced2d6e5c62d3c45d508ae0b8f118","bytes":1579,"category":"equipment","format":"model"}],["tunic-97a397650b",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGg81jcERfoVrha0LP4mAS5KM7wtiZbUNXJxd","sha256":"ce562481559f7092bd09f591949dd68e2044e5098c506c29af3b39ca0d4b69f1","bytes":1621,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6ePJckDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","sha256":"c4f0a80486506e2f4d6df8e374d383c5181a5bf7a356d5e9e5eeb86b7918b60a","bytes":1643,"category":"equipment","format":"model"}]]', '$[*]' COLUMNS (
  id VARCHAR(32) PATH '$[0]',
  previousManifest JSON PATH '$[1]',
  nextManifest JSON PATH '$[2]'
)) AS source ON BINARY asset.`id` = BINARY source.id
SET asset.`characterManifest` = source.nextManifest, asset.`updatedAt` = CURRENT_TIMESTAMP
WHERE asset.`type` = 'CHARACTER' AND asset.`characterConfig` IS NULL
  AND asset.`characterManifest` = source.previousManifest;

-- Plain travel cloaks retain staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('plain-travel-cloak', 'Plain travel cloak', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQuHH2EjhzBPya1rwfCIqOTU0cV5xgsMeo3u2', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJm6ruTaHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","sha256":"5d3ea306da1acc8b3ea1ca75dc2193b462b74275354b715554c202b2f257e36f","bytes":1489,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Panelled field trousers retain staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('panelled-field-trousers', 'Panelled field trousers', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtx9PdzUYJDfpFXWm3nrcPluEtIZqyLkaSV1j', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7mz0xdXKPBOUWGyFuM4DlL1v5HNTZhkte0z6","sha256":"1ca54c882dc2ae9235588254b2486582aa08349d3c947852aa27446e0019b36a","bytes":1628,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Optional fitted equipment retains staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('sleeved-segmented-cuirass', 'Sleeved segmented cuirass', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRB6vSX0udmODoNtpa0FMcwI4k2Eq7nJhyvjl', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc83AwPOSnxBpQqGNDcTHbLmYz8uXAl3oa54t","sha256":"e9b2e9b6930b1bb78909cac8b8697ac56b42112eef0b74e6296f898db3cfed5b","bytes":1502,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('padded-forearm-plates', 'Padded forearm plates', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTtqf8X5IU29dZYJPoOKSh5vmlqatMub3EigH', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTXOCbCP5IU29dZYJPoOKSh5vmlqatMub3Eig","sha256":"6994a6059494ff017161bc8abd13e20a25fed3b2e3477c20452b137b5dfc89d2","bytes":1239,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('draped-field-tabard', 'Draped field tabard', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzum463wemvaQu94EYJs8HpxVzofny6iPtbgC', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJm68mXgHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","sha256":"15ab73815e4561924236a6e933e677c14b174526b3e3125c9525010fd316071f","bytes":1810,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('streamered-leaf-spear', 'Streamered leaf spear', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHPEAdjQvYURJhgs76VZtf9wxpMa13Cq0iOnr', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH4fekLUQvYURJhgs76VZtf9wxpMa13Cq0iOn","sha256":"7dde6f08f3f769e5789ad2c4bc330334165b9ff33a685495469bcdb6754c7cf4","bytes":6264,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Optional mantle and cleaver designs preserve staff-owned definitions.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('frost-crescent-cleaver', 'Frost crescent cleaver', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpNxLRubKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0Lh2LjgrYldRWJcD6vE10SjNsXHeA9pVMfQi","sha256":"e99640859985547ebdf0ceb7ea4afad11a37476d0a113d684984a279aa65e87a","bytes":3108,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('frayed-shoulder-mantle', 'Frayed shoulder mantle', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWB7bUVvszvj71yaSYC0MDOmbko5q9JAGuLHf', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ3rXxQjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","sha256":"47d6ecf79a401f338b714d90fdcf9e7d096f51563bbd2fa32d9929bda2e4df62","bytes":1591,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Long hair follows its fitted ground-contact envelope.
UPDATE `GameAsset` AS asset
JOIN JSON_TABLE('[["hairstyle-fc1d81d2e1",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnXWKRQmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","sha256":"f19ab8630a2612227719ba5603543083fd2593673192c95942fdee83a925d577","bytes":1281,"category":"hair","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4hvunszlYIif5CL8BKvMsOh2ZnmS7yHt0jTD","sha256":"3ef824711ffdab599eb23bfc05f8344685d900d9ea388c06feb50e833cd78ae0","bytes":1313,"category":"hair","format":"model"}]]', '$[*]' COLUMNS (
  id VARCHAR(32) PATH '$[0]',
  previousManifest JSON PATH '$[1]',
  nextManifest JSON PATH '$[2]'
)) AS source ON BINARY asset.`id` = BINARY source.id
SET asset.`characterManifest` = source.nextManifest, asset.`updatedAt` = CURRENT_TIMESTAMP
WHERE asset.`type` = 'CHARACTER' AND asset.`characterConfig` IS NULL
  AND asset.`characterManifest` = source.previousManifest;

-- Optional guard equipment preserves staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('ridged-guard-visor', 'Ridged guard visor', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYFkDvrUOMAlNnPZ41ev6fCGcFK3hmjX9I8W7', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFpNjgBG2iOewJtjGzvNcmEX3TBnoSfMDZPH4","sha256":"f5f2d2eea0142fe2e8dad08765bd71db855b664c4f86d1c9e5882122e0aefdba","bytes":1430,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('lapped-guard-cuirass', 'Lapped guard cuirass', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoNTJRxZ9MPZpHJ7VliuEWDfATdxhv62SXnm4', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ09bMajgrYldRWJcD6vE10SjNsXHeA9pVMfQi","sha256":"050cdb61014da794e938d0616fecce47aa8950c84f457e1fb36fbebe4f693a57","bytes":1659,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('rounded-knee-greaves', 'Rounded knee greaves', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCGSusC26OYrIJuNP1pvSyz29edFtKbngjRcA', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQJIZupjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","sha256":"af069485195b77ee1743cf3704a51ee6fb1d222e2b2b6abb7b2a3efec752a605","bytes":1628,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('ragged-guard-sash', 'Ragged guard sash', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEWpUr3LfKL5D7TAFe29bymSaPCIQ846MdzGg', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7CFD1gXKPBOUWGyFuM4DlL1v5HNTZhkte0z6","sha256":"73b5348c1ae59ddc152cf29d9691c194cf285dc19a04c461075b4a0de000e9fa","bytes":1701,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Named garment dyes keep existing geometry, previews and saved staff choices.
UPDATE `GameAsset` AS asset
JOIN JSON_TABLE('[["shoes-253094259c",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvfXo6FpEmSnXwslYEpV1yOeNL8gMtqhjPdf3","sha256":"f553235494032b2decec484cb15afa4c8cc0bdcc6e3d9fc90ab14033fa70b527","bytes":1467,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYFRwwydOMAlNnPZ41ev6fCGcFK3hmjX9I8W7","sha256":"8504ad3be4f8605e2827bc17049f3e8e68af17ca308fbb84f6c04560866c7e6f","bytes":1524,"category":"equipment","format":"model"}],["long-field-scarf",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJun4pgeYCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8","sha256":"4acb0cbbb4e4934d2c056b058be6f7bc6782b406a84c6879013e04a65b6479b1","bytes":1512,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnjQpt3mojJ0EqeDCvBrNmZaXVdY97gSpOWiA","sha256":"caf368c4b917712eb979433159ce05bb0a7def841476765badb5d0fd292875fd","bytes":1566,"category":"equipment","format":"model"}],["low-neck-wrap",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUwQUQJILCIhwPniJ69VxpvAbTDWkOyGzS8rM","sha256":"00014f840b39c2371de3b9def6314c7847e367f60ca8af31fcee814f2f3a9658","bytes":1479,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHIGGdVQvYURJhgs76VZtf9wxpMa13Cq0iOnr","sha256":"4b8a08f7a166c2dd1a06d23def13bafdcda0e18014207e14b0cd77036a29d3cc","bytes":1536,"category":"equipment","format":"model"}],["rounded-hood",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDpKxyOzEwoh0WXMnscL279N8ayVQUCbRzS3p","sha256":"5c9df989224b10a705c51a2a4e15426f1992d61aa17e04c59fa8af5a742e8678","bytes":1328,"category":"headgear","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ399l7GN8pYHJX5rdkUTfOKtvu2eGIELmSWqB","sha256":"8e8077882ada648d265b1ceb26fd9ef546c2866e4ce30954411e2c3250284240","bytes":1383,"category":"headgear","format":"model"}],["field-shoulder-guards",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2ovoVbnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","sha256":"4b8fc28e5205954ee81d08f6bb132243ea3e0454b9de1ddc61a54955a512cae1","bytes":1380,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQWaET5jhzBPya1rwfCIqOTU0cV5xgsMeo3u2","sha256":"d36480c5cbaead79872d1061e6f3ca9b77fe68aa6f83fb508669ec42879cbbe0","bytes":1437,"category":"equipment","format":"model"}],["wrapped-forearm-plates",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2dfgiInMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","sha256":"37077014c92149055b0faee38ac3bc7db22d4660669f34cf16691896e143694c","bytes":1236,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmhHqfI26OYrIJuNP1pvSyz29edFtKbngjRc","sha256":"025a3d76054011627aae3a8340ab1a423b8cc8cee475857f190c6dcc44113d69","bytes":1289,"category":"equipment","format":"model"}],["gloves-564c192a68",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2pyjZgnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","sha256":"09db2b3f2b9fafc5521d202002818eb825b223d5d87f5b745aa63e18d3a85b78","bytes":1390,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGSlv5mRfoVrha0LP4mAS5KM7wtiZbUNXJxdC","sha256":"3fb89838aae8eb4ca327161b3edf43c07f1a776942866e8bc8baf8009951dd75","bytes":1446,"category":"equipment","format":"model"}],["pants",{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdlEYgWP62PI3ciLaYzgVX8FopBADxSrGmvQl","sha256":"ef69523d3c330283bff10feac87711b006dd0fe056817ebc0a52be72bcb325a4","bytes":1589,"category":"equipment","format":"model"},{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFKQboZG2iOewJtjGzvNcmEX3TBnoSfMDZPH4","sha256":"68a6322b13dbab59662767069eac041f3277fcfa0ee42ac643171a23e3a3614e","bytes":1647,"category":"equipment","format":"model"}]]', '$[*]' COLUMNS (
  id VARCHAR(32) PATH '$[0]',
  previousManifest JSON PATH '$[1]',
  nextManifest JSON PATH '$[2]'
)) AS source ON BINARY asset.`id` = BINARY source.id
SET asset.`characterManifest` = source.nextManifest, asset.`updatedAt` = CURRENT_TIMESTAMP
WHERE asset.`type` = 'CHARACTER' AND asset.`characterConfig` IS NULL
  AND asset.`characterManifest` = source.previousManifest;

-- Optional round shield preserves staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('gem-rim-roundshield', 'Gem-rim round shield', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmmxnoL26OYrIJuNP1pvSyz29edFtKbngjRc', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOfD28HVHevxIThUauQkGJEBY3D2cPqy8f5sp","sha256":"d0ad7e42537de58c743d7889d49011679d652ef5b132bd579d3a37a2921c4bca","bytes":3141,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Optional serpent headgear preserves staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('scaled-serpent-hood', 'Scaled serpent hood', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunI8s0VCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbWOmECAtYUndMi56GkX19q0A4PzyeIloBrEa","sha256":"d8880113ae62c5ca5d2f9f21b06933cb828edabf0d415ebf70b505d947918ef2","bytes":1717,"category":"headgear","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Optional scale armour preserves staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('scaled-serpent-cuirass', 'Scaled serpent cuirass', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeICRDAyV3OvUJQExAi0bGoIZDF74LqSnHRdp', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQZRkX2jhzBPya1rwfCIqOTU0cV5xgsMeo3u2","sha256":"1f24de6e4eb8fb3ad30b3f64f9b439022306a62b31358262302eb6904f9ca1d1","bytes":1972,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Optional fitted equipment preserves staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('paired-serpent-pauldrons', 'Serpent crest pauldrons', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy3CrkLukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaf51XYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQkr","sha256":"c85887dd4c11d75b778bbcbb2737a75fdc3cedb12186665c3ecc1a4d5799e627","bytes":1754,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('scaled-serpent-tassets', 'Scaled serpent tassets', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIL2QZwxfOewksxBoS1HQCihpL7c42Ky9uUFv', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSDPVQG3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","sha256":"af309744526470dd416cb65d46b09c978be7e53aa9a713ce734bbfea49c2db2e","bytes":2026,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('ragged-serpent-cloak', 'Ragged serpent cloak', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPGS9b5pKeUGyX2kj6u45AOQiSa1zYH0mqZoc', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJD7VAYBzEwoh0WXMnscL279N8ayVQUCbRzS3p","sha256":"1b1dc53d6d6c10e64219a22ed6441c8a6b342bf36b664054a6ec58453b24ac4e","bytes":1660,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('serpent-broadsword', 'Serpent broadsword', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7dbh5pkXKPBOUWGyFuM4DlL1v5HNTZhkte0z', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJT8w2zU5IU29dZYJPoOKSh5vmlqatMub3EigH","sha256":"d5bceef71da3ad7ce9ef98af8848263b6fe654639f18bda501994e01f2c57d06","bytes":3399,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Optional guard equipment preserves staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('scaled-guard-hood', 'Scaled guard hood', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCMAML4yV3OvUJQExAi0bGoIZDF74LqSnHRd', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8BCqoBDkkp45TvAnoIBa0rtCf1lbyXYjVKQ2","sha256":"994db94a3959e66e3fa92687fdf1e21c71bc7c5a594cd5cae7a508b8eda2a9c2","bytes":1673,"category":"headgear","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('riveted-roundshield', 'Riveted round shield', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn1OswemojJ0EqeDCvBrNmZaXVdY97gSpOWiA', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRckG3uC0udmODoNtpa0FMcwI4k2Eq7nJhyvj","sha256":"8cf8afbe4de27af90c90e550e6b58145b7de6e253bc5d8a833b7cf51743d8dbc","bytes":3177,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('patrol-leaf-spear', 'Patrol leaf spear', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmSsuAoHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2g4LQDnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","sha256":"50f668ec47816c203b422d5f5ac3f42428b710176c7825bbc6e24d7ba160292f","bytes":6001,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Exact fitted publications retain custom posters, colours and staff metadata.
UPDATE `GameAsset` AS asset JOIN (SELECT 'rounded-knee-greaves' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQJIZupjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","sha256":"af069485195b77ee1743cf3704a51ee6fb1d222e2b2b6abb7b2a3efec752a605","bytes":1628,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQhE1LdjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","sha256":"5393867a220548930e11b28ddcf40b1997c254a2488d5e4bb5ba2a989a46da59","bytes":1634,"category":"equipment","format":"model"}' AS JSON) AS nextManifest) AS source ON BINARY asset.`id` = BINARY source.id
SET asset.`characterManifest` = source.nextManifest, asset.`updatedAt` = CURRENT_TIMESTAMP
WHERE asset.`type` = 'CHARACTER' AND asset.`characterConfig` IS NULL
  AND asset.`characterManifest` = source.previousManifest;

-- Optional wrap clothing preserves staff-owned designs.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('water-wrap-tunic', 'Water wrap tunic', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHykkcMQvYURJhgs76VZtf9wxpMa13Cq0iOnr', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpXmBdebKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","sha256":"c06b4df78b3ab908353913311bdae042e52aeb834704d9c7f6e166ea170b116f","bytes":1819,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Exact publications retain staff posters, colour selections and metadata.
UPDATE `GameAsset` AS asset JOIN (
SELECT 'rounded-hood' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ399l7GN8pYHJX5rdkUTfOKtvu2eGIELmSWqB","sha256":"8e8077882ada648d265b1ceb26fd9ef546c2866e4ce30954411e2c3250284240","bytes":1383,"category":"headgear","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz9RGfdemvaQu94EYJs8HpxVzofny6iPtbgCZ","sha256":"5a0e1946f571e11a85c78c9206f116a4489a20758925f513070cd84c6f6a9fdb","bytes":1406,"category":"headgear","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'pants' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFKQboZG2iOewJtjGzvNcmEX3TBnoSfMDZPH4","sha256":"68a6322b13dbab59662767069eac041f3277fcfa0ee42ac643171a23e3a3614e","bytes":1647,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCVM0Hw26OYrIJuNP1pvSyz29edFtKbngjRcA","sha256":"698302513cfccd7234d12882e9d688a69b6d60085aae791c4ac95d38947b7bfe","bytes":1671,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'boots' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXPdoftFqIOpAoLKbZ4nW9Rsil2V67yuFwQhq","sha256":"196ee27261b3286098a9d503404d5be82731a94d007900ecece411d3fd22b6d7","bytes":1500,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2MONPinMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","sha256":"f033c9b09008bb6564d799d2d7e26b32269d52bf8e47e4ac97d51e4cc9168663","bytes":1524,"category":"equipment","format":"model"}' AS JSON) AS nextManifest) AS source ON BINARY asset.`id` = BINARY source.id
SET asset.`characterManifest` = source.nextManifest, asset.`updatedAt` = CURRENT_TIMESTAMP
WHERE asset.`type` = 'CHARACTER' AND asset.`characterConfig` IS NULL
  AND asset.`characterManifest` = source.previousManifest;

-- Native furniture floor framing preserves authored ground anchors.
UPDATE `Item`
SET `furnitureData` = JSON_SET(`furnitureData`,
  '$.geometry.footprint.y', 67.29382170006484,
  '$.geometry.footprint.height', 28.995240799935157,
  '$.views."90".geometry.footprint.y', 18.901232895465924,
  '$.views."90".geometry.footprint.height', 72.50501710453408,
  '$.views."180".geometry.footprint.y', 59.394845840638354,
  '$.views."180".geometry.footprint.height', 28.30046665936165,
  '$.views."270".geometry.footprint.y', 17.34316830406668,
  '$.views."270".geometry.footprint.height', 78.09954002926666
), `updatedAt` = NOW(3)
WHERE BINARY `id` = BINARY 'fJ70Qja34mW8AkOLDN-Bd'
  AND `itemType` = 'FURNITURE' AND `hidden` = 1
  AND BINARY `image` = 'https://ui0arpl8sm.ufs.sh/f/content--6E_8jdR-HP5GYEyvPtGB-0.webp'
  AND `furnitureData` = CAST('{"views":{"90":{"image":"https://ui0arpl8sm.ufs.sh/f/content-jrwO99fcXcGrpyPP2muNn-0.webp","width":10.819753086419752,"geometry":{"footprint":{"x":27.34375,"y":70.3125,"width":52.34375,"height":21.09375},"aspectRatio":0.6666666666666666,"visibleBounds":{"x":27.34375,"y":7.03125,"width":52.34375,"height":84.375}},"groundAnchor":91.40625},"180":{"image":"https://ui0arpl8sm.ufs.sh/f/content-yc54qISgt0o-2rDXATKdA-0.webp","width":24.589198036006547,"geometry":{"footprint":{"x":9.505208333333332,"y":68.5546875,"width":79.55729166666666,"height":19.140625},"aspectRatio":1.5,"visibleBounds":{"x":9.505208333333332,"y":11.1328125,"width":79.55729166666666,"height":76.5625}},"groundAnchor":87.6953125},"270":{"image":"https://ui0arpl8sm.ufs.sh/f/content-exx_WJTbI01dFQ3gTXdTI-0.webp","width":10.044699140401145,"geometry":{"footprint":{"x":18.5546875,"y":72.72135416666667,"width":69.3359375,"height":22.721354166666664},"aspectRatio":0.6666666666666666,"visibleBounds":{"x":18.5546875,"y":4.557291666666666,"width":69.3359375,"height":90.88541666666666}},"groundAnchor":95.44270833333331}},"width":24,"action":null,"isFloor":false,"geometry":{"footprint":{"x":11.067708333333332,"y":73.681640625,"width":81.51041666666666,"height":22.607421875},"aspectRatio":1.5,"visibleBounds":{"x":11.067708333333332,"y":5.859375,"width":81.51041666666666,"height":90.4296875}},"groundAnchor":96.2890625}' AS JSON);

-- Native garment motions and equipment preserve staff-owned definitions.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('tidebound-travel-coat', 'Tidebound travel coat', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7RwGkDXKPBOUWGyFuM4DlL1v5HNTZhkte0z6', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPQbTSXpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","sha256":"ed811a01e356a661aef2f1fa13aaff40a7448deee031cc1ebbb513276090a4fc","bytes":1907,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('oathkeeper-lantern-kit', 'Lantern and knife', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ8MF2VjhzBPya1rwfCIqOTU0cV5xgsMeo3u2', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZODJbZaYQrBIUTu69nkMxWmS4ah0O7LVCp8b","sha256":"c6e5349bedeb0a930e8e9c384e8a7c6bd04bfac416c103fe991b4e0bcc51ff46","bytes":5666,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('oathkeeper-left-knife-kit', 'Lantern and left-hand knife', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzIy1Z1emvaQu94EYJs8HpxVzofny6iPtbgCZ', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcJdRerSnxBpQqGNDcTHbLmYz8uXAl3oa54ti","sha256":"60b5ba85ddd568fbbae18bae3096228df025a91227bfdcdcaab6e4919e9fac64","bytes":5610,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('wayfinder-compass-spike-kit', 'Compass and waymark spike', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7JNpaIXKPBOUWGyFuM4DlL1v5HNTZhkte0z6', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzuMV2KsemvaQu94EYJs8HpxVzofny6iPtbgC","sha256":"d8866279d8faf4f166926148962a821e156e224cdd012d0df9a77b8585b221b3","bytes":5809,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('wayfinder-left-spike-kit', 'Compass and left-hand spike', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhPw8osMfUBdnwAX5LTajlNc4mrgzi0RJtqpM', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ1n1fpjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","sha256":"4760656787caf04a572761a7589598872e1c49ba7b5bcb5eb5bd6987fdca6546","bytes":5778,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

UPDATE `GameAsset` AS asset JOIN (
SELECT 'wind-mantle' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4hiK4vAlYIif5CL8BKvMsOh2ZnmS7yHt0jTD","sha256":"85f63da1fe59fb4bdb64d73784cd45680badb552ad4dbc3cd6511d5c5adba10c","bytes":1575,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6M7cUADfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","sha256":"e6c73151119dc3c1fb194cf992018e8f1d69bd6ef4c98beedecad479d2a47455","bytes":1578,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'river-wrap-tunic' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDNQxWEzEwoh0WXMnscL279N8ayVQUCbRzS3p","sha256":"2d5f3351a2cf82a1d09358b275df9cc6b27d0c5ba001b0eab04910fd61386014","bytes":1842,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzvHNPsemvaQu94EYJs8HpxVzofny6iPtbgCZ","sha256":"30895d8aa9be85d37c75466f8ad4199ab2ac1317d108ddfe94b18810470ad8f5","bytes":1862,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'river-braid' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpcLIMIbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","sha256":"edb490eee428ec23e5f850cc7ca49a0df2af9e9d5fccd6e67eb0e6a92ee6d561","bytes":1275,"category":"hair","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHV6ReKQvYURJhgs76VZtf9wxpMa13Cq0iOnr","sha256":"41e01c68e779715d21eb249eaeb7776f7750cbe9f04ee61bb0a12341fefdffed","bytes":1301,"category":"hair","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'ragged-wrap-tunic' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc93PHxSnxBpQqGNDcTHbLmYz8uXAl3oa54ti","sha256":"b467b90a673a53bf92116f78fbac6223c97fac5f8a13f22c82c1e59a74e1aabd","bytes":1938,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunjR66fCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8","sha256":"8d2bb51b38280ee209854f3bc594434ae4bee32cfe95f2214d15d47175d24685","bytes":1944,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'marsh-wrap-tunic' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlTmtuYrWYxAsuC7ofQn9pM45OD0ERqkdBXJU","sha256":"ba78c25d5db38f200050620c384e031b4a66200d71b7ec67f91076100fbd1683","bytes":2059,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbyZkLqAtYUndMi56GkX19q0A4PzyeIloBrEa","sha256":"5e1fb918026eb6d4cdabb45cf793943bc818a85c8b3fb7d6ca4b7112fb3d1878","bytes":2111,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'segmented-field-vest' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWhiIsgvszvj71yaSYC0MDOmbko5q9JAGuLHf","sha256":"b7178911989c29f75e9579c1dea0fc75ec090b942305bf37b0543c4dd9bb07cb","bytes":1527,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuvV9OMCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","sha256":"8e2df0bf569c08f5ffd8f18b7568d3a1234ec37dbed6a05359fe2d9e0c3a0030","bytes":1502,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'brawler-wrap-tunic' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnMqgT5mojJ0EqeDCvBrNmZaXVdY97gSpOWiA","sha256":"033e60c2763031b8f482f841e2905f50df2611f6683b5e5df4aeeb3a16dfe771","bytes":1959,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJado7aoYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk","sha256":"78dd8f75a566b872ab11f352054242073507063c5f4b133986da83d978678836","bytes":1960,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'split-field-coat' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8CUqUQkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q","sha256":"79bc12a40288e4edf5ac9234533aa2480e453f85a66ee01f4ed45219f35332c7","bytes":1971,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtfzjvrUYJDfpFXWm3nrcPluEtIZqyLkaSV1j","sha256":"ccd2530bdc82855fad9707da6411edf026ef327a26b810446d2f7892a9809d57","bytes":1944,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'edged-field-coat' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJo2uEHoZ9MPZpHJ7VliuEWDfATdxhv62SXnm4","sha256":"8ca2dcd94a20731075a725dafdb298f402a0c24b5d51a143c59695a1a65ba2eb","bytes":1950,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIsUgb9xfOewksxBoS1HQCihpL7c42Ky9uUFv","sha256":"5a493009fd81b9aa852f5b3d03af832a550028e3b686e2f84abae7d51b82fd18","bytes":1979,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'long-field-scarf' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnjQpt3mojJ0EqeDCvBrNmZaXVdY97gSpOWiA","sha256":"caf368c4b917712eb979433159ce05bb0a7def841476765badb5d0fd292875fd","bytes":1566,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuxGWI4CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","sha256":"43a1cfeedd881353c523c4e8a0263aa3b11fbf660ab8779d1b42faac598cc520","bytes":1606,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'lapped-hip-guards' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrIWEU6huJPmdY8zI2ptZXAoEj1c6BMKvrQOx","sha256":"d413dfe01295aa2002f9a4d3163bdc328926a1a2c06cd891bc245c94525a329b","bytes":1534,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXIGZK7qIOpAoLKbZ4nW9Rsil2V67yuFwQhqv","sha256":"c70ff3262a3796975bcc90fd5dba5de4326e12fe36464b558873b02f387316f9","bytes":1514,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'spiral-scout-wrap' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeUm7SgyV3OvUJQExAi0bGoIZDF74LqSnHRdp","sha256":"8f8049645a1cff5d46db9908dc307e0544f71c69d42677efeb1c76a31f8a2d5a","bytes":1865,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSHxu0Z3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","sha256":"3f024437fb4b6c54f333ec72dfeea6d8e171fd2b4e14efcf24038411bb7e68d5","bytes":1840,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'long-sleeved-field-wrap' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVRzKYVUF2veAXohUuE59nTQHRJIYjtiG18aF","sha256":"ace991e193dec96668504221f0c0edcf8d307f1683096c372606bd0da4670d04","bytes":1897,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUkmDY0ILCIhwPniJ69VxpvAbTDWkOyGzS8rM","sha256":"168c03529701216fa48c28e087f33ed079299db592307df3da080ea3621bc913","bytes":1919,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'long-sleeved-field-coat' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJW57JLNvszvj71yaSYC0MDOmbko5q9JAGuLHf","sha256":"4a5ae1ec3b0a006ebac03df3eea5ac233ef03ecee8524d2bce692b779f7fb31c","bytes":1942,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZi6E53aYQrBIUTu69nkMxWmS4ah0O7LVCp8b","sha256":"858137a581ba7e06bc27989a5f23039a4bb512f1bc106979e93604f703602c2a","bytes":1959,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'hanging-side-sash' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbUox1NAtYUndMi56GkX19q0A4PzyeIloBrEa","sha256":"54e90a324ce915d47d16523bbc964e0749880a5b07892c2263db236d8fd080a2","bytes":1467,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPgJol3pKeUGyX2kj6u45AOQiSa1zYH0mqZoc","sha256":"75ec656b8ad69c9b8e02da9b86552be7ce90d58c373b078c716e5063cdfc5286","bytes":1492,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'single-shoulder-wrap' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtj9LFXUYJDfpFXWm3nrcPluEtIZqyLkaSV1j","sha256":"63487cc4f278adea537c9b5df4d32cc60285d36ff8312a97ed5bb59e12fddc95","bytes":1812,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ00ncE3grYldRWJcD6vE10SjNsXHeA9pVMfQi","sha256":"437b8c2c9975dc4e04b5be81ede53778094abf6dd4ef0c5c695c10461d408582","bytes":1819,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'hinged-field-tassets' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeRT951yV3OvUJQExAi0bGoIZDF74LqSnHRdp","sha256":"8ddb1f5e7fa26d16f5c2009e122a6dc70bebc042c61c72eeebfc3f4618e722fe","bytes":1377,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnN4CCKmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","sha256":"51626c49ca42dbf5eba7f3e3d9f8abe21ccd5c9dfc0c1a8e544bb1e6817a358d","bytes":1375,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'plain-travel-cloak' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJm6ruTaHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","sha256":"5d3ea306da1acc8b3ea1ca75dc2193b462b74275354b715554c202b2f257e36f","bytes":1489,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPC16GfpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","sha256":"0f2acd0c5eb3376654f3cf866a32c23219dd53a70fe7802720747d75ca27fdfe","bytes":1521,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'draped-field-tabard' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJm68mXgHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","sha256":"15ab73815e4561924236a6e933e677c14b174526b3e3125c9525010fd316071f","bytes":1810,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlhtozsjhzBPya1rwfCIqOTU0cV5xgsMeo3u","sha256":"d06bc47355de86ac086ac1cb571de79eb27756de51d32e6ee9f0a96d28d2ff62","bytes":1796,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'frayed-shoulder-mantle' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ3rXxQjhzBPya1rwfCIqOTU0cV5xgsMeo3u2","sha256":"47d6ecf79a401f338b714d90fdcf9e7d096f51563bbd2fa32d9929bda2e4df62","bytes":1591,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8B1sCaxkkp45TvAnoIBa0rtCf1lbyXYjVKQ2","sha256":"2706af2e602f1cf784fc0131463faaffb3f3729d2f7f945ac7af072ac4725f90","bytes":1537,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'ragged-guard-sash' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7CFD1gXKPBOUWGyFuM4DlL1v5HNTZhkte0z6","sha256":"73b5348c1ae59ddc152cf29d9691c194cf285dc19a04c461075b4a0de000e9fa","bytes":1701,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0V7iBIgrYldRWJcD6vE10SjNsXHeA9pVMfQi","sha256":"32a59ae4ab30694c003ce6998ba044bfea26c0cdf823247e4b0acf0d0886cbd6","bytes":1728,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'paired-serpent-pauldrons' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaf51XYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQkr","sha256":"c85887dd4c11d75b778bbcbb2737a75fdc3cedb12186665c3ecc1a4d5799e627","bytes":1754,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCfGs6N26OYrIJuNP1pvSyz29edFtKbngjRcA","sha256":"b4076f480e75f1385d3a77b63bdf992be0b57c8b5bcfb918b207ffd3f4ba594c","bytes":1751,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'scaled-serpent-tassets' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSDPVQG3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH","sha256":"af309744526470dd416cb65d46b09c978be7e53aa9a713ce734bbfea49c2db2e","bytes":2026,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5sbQwN797jl4ubX8xrRqTZasyMp2WA5eLGUP","sha256":"3e6077beb9e4147cac183e339abcba18fc8188e1ab45e44f2282fa11dd4760f6","bytes":2068,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'ragged-serpent-cloak' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJD7VAYBzEwoh0WXMnscL279N8ayVQUCbRzS3p","sha256":"1b1dc53d6d6c10e64219a22ed6441c8a6b342bf36b664054a6ec58453b24ac4e","bytes":1660,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJANUr4goZUC4muiGcQNzjfEndY5y1w20B8hTW","sha256":"da87dd8dfa2fd72339a43687c07dff1b2a415b581f9facc42e384c112c5d775c","bytes":1662,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'water-wrap-tunic' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpXmBdebKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","sha256":"c06b4df78b3ab908353913311bdae042e52aeb834704d9c7f6e166ea170b116f","bytes":1819,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJw7A2GHbT2j854CWbaITZyegfXimvd7s16cO0","sha256":"d738097e0d4c109c70b8f0d170f5e04917f0cb7629d98c8727159c0a761cf6fe","bytes":1791,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'pants' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCVM0Hw26OYrIJuNP1pvSyz29edFtKbngjRcA","sha256":"698302513cfccd7234d12882e9d688a69b6d60085aae791c4ac95d38947b7bfe","bytes":1671,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6XfysQDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","sha256":"a422da05a86b3ee15069d477d9f4a1573db87347a0a72e9d0a4827bce6c38719","bytes":1687,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'boots' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2MONPinMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","sha256":"f033c9b09008bb6564d799d2d7e26b32269d52bf8e47e4ac97d51e4cc9168663","bytes":1524,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgem3M9cU9cpECTimBdjaqbNn7vQsxGR1wLk4","sha256":"37f267880aef3a17df93c15665020824fe043aade6db65be3fe196acb6c92d08","bytes":1555,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'rounded-hood' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz9RGfdemvaQu94EYJs8HpxVzofny6iPtbgCZ","sha256":"5a0e1946f571e11a85c78c9206f116a4489a20758925f513070cd84c6f6a9fdb","bytes":1406,"category":"headgear","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJd7QyDAP62PI3ciLaYzgVX8FopBADxSrGmvQl","sha256":"41948f4eca30a1cf673075fa72ea16810b1411af648efde3fbf7e41535c0761b","bytes":1437,"category":"headgear","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'low-neck-wrap' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHIGGdVQvYURJhgs76VZtf9wxpMa13Cq0iOnr","sha256":"4b8a08f7a166c2dd1a06d23def13bafdcda0e18014207e14b0cd77036a29d3cc","bytes":1536,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2zwKf0nMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","sha256":"0cc3e06f9e0b29af656c3f8dea0a21c4d173442a7564e3c5e7516da38f1e705d","bytes":1552,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'mask' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYDI28fOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d","sha256":"9681b8acac85a5a1fcf5d0cf7e92295d1aa01767adbd5ac5ab183da44e3694a1","bytes":1473,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5NJs4o797jl4ubX8xrRqTZasyMp2WA5eLGUP","sha256":"f4c4708f19d0cf5da4f257e5c58a225b4c8e9b28672ca2f1f8bffe0b4b5bbdd6","bytes":1490,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'glowing-eyes' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1UmgMl6bo95WClq4K0wxZUmJcvThgdVenO3P","sha256":"2cba9756d68f959855021183a6abe366da91e1a76438a7197e6a419bb3baff6d","bytes":1173,"category":"accessory","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAfWM3doZUC4muiGcQNzjfEndY5y1w20B8hTW","sha256":"4572a3e9e7b6cdbc85fd15968b2ae7b0d48675efed911da4428d31ca296f2bce","bytes":1187,"category":"accessory","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'gloves' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4kLqKclYIif5CL8BKvMsOh2ZnmS7yHt0jTD3","sha256":"c7ecd220c7a60b229ef1b28e37e7832e778c07800a83b327deb895d281c30b14","bytes":1357,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvJ5uG5EmSnXwslYEpV1yOeNL8gMtqhjPdf36","sha256":"fb79ad350f4442636dd445e87bbfa2229d3cbea3e1551e3adfe67aa04e3d64ad","bytes":1374,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'padded-forearm-plates' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTXOCbCP5IU29dZYJPoOKSh5vmlqatMub3Eig","sha256":"6994a6059494ff017161bc8abd13e20a25fed3b2e3477c20452b137b5dfc89d2","bytes":1239,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMfGxhPrWYxAsuC7ofQn9pM45OD0ERqkdBXJ","sha256":"18f0b2fc03ee0b1089dc4f01686e3d0176da46520c8d6df13e3cae83ae437aef","bytes":1278,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
UNION ALL
SELECT 'bound-shin-guards' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpxuprQbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","sha256":"ac149b0081cd2563510e3ad17a81596153ef4db9fa282e3667f5928703f0ac99","bytes":1443,"category":"equipment","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3jrf6X8pYHJX5rdkUTfOKtvu2eGIELmSWqBx","sha256":"be37d79e9ab0d1c682a46a7122744b50681cbb5bf9a0c6a9b2a747c485b54253","bytes":1471,"category":"equipment","format":"model"}' AS JSON) AS nextManifest
) AS source ON BINARY asset.`id` = BINARY source.id
SET asset.`characterManifest` = source.nextManifest, asset.`updatedAt` = CURRENT_TIMESTAMP
WHERE asset.`type` = 'CHARACTER' AND asset.`characterConfig` IS NULL
  AND asset.`characterManifest` = source.previousManifest;

-- Training clothing and a hair palette preserve staff-owned definitions.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('crossed-training-tunic', 'Crossed training tunic', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunnGzYsCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6qLbyQDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH","sha256":"9a34c317f134af719b8f18117031b3132152a5dcf9b11cb87eee0ee27faebc54","bytes":1949,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('loose-training-trousers', 'Loose training trousers', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHEhMtvQvYURJhgs76VZtf9wxpMa13Cq0iOnr', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJelMED0yV3OvUJQExAi0bGoIZDF74LqSnHRdp","sha256":"d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","bytes":1576,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

UPDATE `GameAsset` AS asset JOIN (
SELECT 'hair-low-spikes' AS id, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnVrlzgmojJ0EqeDCvBrNmZaXVdY97gSpOWiA","sha256":"01ee4124cd4d5e0e8b401df6ff591d62875d2e09fb2c9f6907963f1315248035","bytes":1276,"category":"hair","format":"model"}' AS JSON) AS previousManifest, CAST('{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJniG5tImojJ0EqeDCvBrNmZaXVdY97gSpOWiA","sha256":"c9b3717adc361508fb77c4121695d48807cece3493125129b2571cac57272602","bytes":1294,"category":"hair","format":"model"}' AS JSON) AS nextManifest
) AS source ON BINARY asset.`id` = BINARY source.id
SET asset.`characterManifest` = source.nextManifest, asset.`updatedAt` = CURRENT_TIMESTAMP
WHERE asset.`type` = 'CHARACTER' AND asset.`characterConfig` IS NULL
  AND asset.`characterManifest` = source.previousManifest;

-- Travel-wrap design preserves staff-owned definitions.
INSERT INTO `GameAsset` (`id`, `name`, `type`, `image`, `url`, `hidden`, `licenseDetails`, `characterConfig`, `characterManifest`) VALUES ('open-travel-kimono', 'Open-front travel wrap', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAY45L2pKeUGyX2kj6u45AOQiSa1zYH0mqZo', '', false, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxQKeESWZsq9k0Von5rUfP6OgQ2TyptCKHS4u","sha256":"cca8b162f066167cb0706fb861214f0c3d5c2fcd345deac047c3df78d3a74ad6","bytes":1853,"category":"equipment","format":"model"}') ON DUPLICATE KEY UPDATE `id` = `GameAsset`.`id`;

-- Modular ceremonial equipment preserves any existing staff design with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('single-hand-flames', 'Single-hand flames', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFvm7I6G2iOewJtjGzvNcmEX3TBnoSfMDZPH4', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJttgxS5UYJDfpFXWm3nrcPluEtIZqyLkaSV1j","sha256":"80c298733d875ab037f0d7818d633530d2ac0a2e45e7eaa2fb770574fcb159fd","bytes":1164,"category":"equipment","format":"model"}'),
('radiant-wheel', 'Radiant wheel', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJM8UK9EtsO4cexqW2RDgkE3zZbNXSFGitmnar', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJafuPWgYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk","sha256":"1bb81a6f6d5dc3e8cab1104fa1c26320645e61d75845eaabd2442a2967bfa42e","bytes":1470,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- A handheld lantern retains existing staff designs with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('ceremonial-lantern', 'Ceremonial lantern', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7B54RvXKPBOUWGyFuM4DlL1v5HNTZhkte0z6', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWksNNzvszvj71yaSYC0MDOmbko5q9JAGuLHf","sha256":"d9a710e4ad9811b1ba3eeb4abd4258eadc91b74954763dad7043bf0975353214","bytes":7797,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('field-archer-bow', 'Field archer bow', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnvRyD9mojJ0EqeDCvBrNmZaXVdY97gSpOWiA', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4Dwvg9lYIif5CL8BKvMsOh2ZnmS7yHt0jTD3","sha256":"fbe8b75e592ffbd799b454aef46df5e9197259af9d347cef288534bd1b3e0410","bytes":3495,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('archer-quiver', 'Archer quiver', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlxnSBrjhzBPya1rwfCIqOTU0cV5xgsMeo3u', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0S8AJpDgrYldRWJcD6vE10SjNsXHeA9pVMfQ","sha256":"4c387005256f05a6b85d70293a29b631abbfd81eba2ec87c5754306bd8c0d60a","bytes":1518,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('crescent-warblade', 'Crescent warblade', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVnecNSF2veAXohUuE59nTQHRJIYjtiG18aF4', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQ8Y573jhzBPya1rwfCIqOTU0cV5xgsMeo3u2","sha256":"0d3a3547d35b2e382729054bc3f6da69e685f5dbf81d196493032e4e3bb0d56b","bytes":3069,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('royal-crescent-saber', 'Royal crescent saber', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ65yfxEDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJutD17vCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","sha256":"0c7286395c32125c32a1c8ed5a1a33e1cc8ce21c5351f1b8ce62aad10133277c","bytes":3105,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('kiln-key-staff', 'Kiln key staff', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIvNGlP1xfOewksxBoS1HQCihpL7c42Ky9uUF', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpg9lXhbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D","sha256":"adfd3bbdd8d9de1a8a30c5a3c4fbc646fe304186b0ebb80c537c1c8d1d085b46","bytes":7177,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('long-chain-sickle', 'Long-chain sickle', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJns9P25mojJ0EqeDCvBrNmZaXVdY97gSpOWiA', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZ986qVaYQrBIUTu69nkMxWmS4ah0O7LVCp8b","sha256":"426ae9f2fed86b798938dafa9cca560a74ebc078e2f0c286a807b338871d31e2","bytes":3680,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('seal-card-fan', 'Paper seal fan', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIMejQzxfOewksxBoS1HQCihpL7c42Ky9uUFv', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzEq47yemvaQu94EYJs8HpxVzofny6iPtbgCZ","sha256":"d72dfebd023ab6df7e4dfa4938a2dcaa23d660af43036864555127891170475b","bytes":3081,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('jester-cap', 'Jester cap', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQSV06mojJ0EqeDCvBrNmZaXVdY97gSpOWiA', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3ykYCH8pYHJX5rdkUTfOKtvu2eGIELmSWqBx","sha256":"82c1b136e7c41fbb0c8be874086671b4b4e5982eac348b364120c823e35b4eb9","bytes":1542,"category":"headgear","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('crystal-visage', 'Crystal visage', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0BCo1wgrYldRWJcD6vE10SjNsXHeA9pVMfQi', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1zDq5ss6bo95WClq4K0wxZUmJcvThgdVenO3","sha256":"6ae3dadd1bec417cb4bf3f9d5d6cd09110a0192335801fdd79ae0dca0fa01153","bytes":1425,"category":"head","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('crystal-guardian-armor', 'Crystal guardian armour', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1zexfuk6bo95WClq4K0wxZUmJcvThgdVenO3', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQlECOQ4jhzBPya1rwfCIqOTU0cV5xgsMeo3u","sha256":"ced514d02f20af8333402de22bf6ec77989c95291bfacf1ce998ae96cd83179b","bytes":1339,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('long-chain-flail', 'Long-chain flail', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3ucV2y8pYHJX5rdkUTfOKtvu2eGIELmSWqBx', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtEivPFUYJDfpFXWm3nrcPluEtIZqyLkaSV1j","sha256":"b7e59db4467f3c04dbc6bf1e85a95a7fdaa7de20de62302afc9dbb734f4d6ed6","bytes":3717,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('caged-crystal-staff', 'Caged crystal staff', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcB5lR6SnxBpQqGNDcTHbLmYz8uXAl3oa54ti', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSkCl9Sc3jWrEB7TyZlmpoAxMK5Qi16kNPVJu","sha256":"2c2ea3c90f32071ef9793cdf490910c27a32ad9d5534e0fb3b43c6b9ae270db6","bytes":7264,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('inspection-canister', 'Inspection canister', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunrVEzhCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTlm6HS5IU29dZYJPoOKSh5vmlqatMub3EigH","sha256":"7e673915df27514688589eecd5f9041428ac2f58215f312fe198351f24aaab81","bytes":7172,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('foundry-crucible', 'Foundry crucible', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGkmsCwRfoVrha0LP4mAS5KM7wtiZbUNXJxdC', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWgZzZDvszvj71yaSYC0MDOmbko5q9JAGuLHf","sha256":"8e0b47771aa36024b9b68d4ac14c30794560a1efeb524fd0d9c9eff3d14c5508","bytes":7249,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('ampoule-toolcase', 'Twin ampoule toolcase', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQxFhPgjhzBPya1rwfCIqOTU0cV5xgsMeo3u2', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOuHw2iVHevxIThUauQkGJEBY3D2cPqy8f5sp","sha256":"f229e37a2a9691541c8976181289a054d3494e1990c1b2b23f81e8cef9afbe2e","bytes":7277,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('industrial-tank-pack', 'Industrial twin tank pack', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzoSE13emvaQu94EYJs8HpxVzofny6iPtbgCZ', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJP1wm7ApKeUGyX2kj6u45AOQiSa1zYH0mqZoc","sha256":"b557329b413a2e9bc9800040e4be19088f8dfd224d615ab293a2a3984f070209","bytes":1537,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('leather-work-apron', 'Leather work apron', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuBtZ6JCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtxEymXXUYJDfpFXWm3nrcPluEtIZqyLkaSV1","sha256":"5d3d1d208cb01e0f11f1587d8d80807d34bb98dceb723f04c8f42e933d612b8e","bytes":1933,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('winter-scout-coat', 'Winter scout coat', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbPkKQ1AtYUndMi56GkX19q0A4PzyeIloBrEa', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2DmeFVnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8","sha256":"c59c254bc899f5c03d592a0fe7af954013173377e8d10c391e52455d34dafe5d","bytes":1774,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('winter-scout-cap', 'Winter scout cap', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH5HLGwQvYURJhgs76VZtf9wxpMa13Cq0iOnr', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjLUcuQ4XzPI8f1v96qBot0Q3wsUp2nxu7SMb","sha256":"1727179fabef30cb5fd8e260dda2cc1a9a8d6f135e75465702abd4f9729cbeb9","bytes":1538,"category":"headgear","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- Modular design keeps any existing staff-owned definition with the same identity.
INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('skeletal-visage', 'Skeletal visage', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhfcyPFMfUBdnwAX5LTajlNc4mrgzi0RJtqpM', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEOKAJoLfKL5D7TAFe29bymSaPCIQ846MdzGg","sha256":"584f52be0bf21a4656b292eb27eafe4c869802c0a75898d01c2e928502713ee8","bytes":1385,"category":"head","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

-- NPC wardrobe items supply appearance independently of combat inventory.
INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'foundry-work-apron', 'Foundry Work Apron', 'A brown leather apron with silver trim over black work clothes.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'CHEST', 'SELF', design.image, design.id, 'black',
  JSON_OBJECT('cloth','black','gem','brown','leather','brown','secondary','black','trim','silver'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'leather-work-apron' AND BINARY design.id = 'leather-work-apron' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '5d3d1d208cb01e0f11f1587d8d80807d34bb98dceb723f04c8f42e933d612b8e'
ON DUPLICATE KEY UPDATE id = Item.id;

-- Preserve staff choices and only dress verified AI accounts with unchanged artwork.
INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id IN ('foundry-work-apron')
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId IN (
    '81lnIP-q97gItQYWl5vWD', 'hBbq6ZO4JJE11ZIjGwN4k', 'sXqGpkQlGDvPr8Tjf_G0J', 'ySwv3MDO5a-fzUF99M3pi')
  AND actor.isAi = TRUE AND actor.isSummon = FALSE AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/lzAi8J-6y6bxAPPyL3POX.webp'
  AND costume.itemType = 'COSMETIC' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND (
    (BINARY costume.id = 'foundry-work-apron' AND BINARY costume.name = 'Foundry Work Apron' AND costume.slot = 'CHEST'
      AND costume.characterColor = 'black' AND costume.characterMaterialColors = JSON_OBJECT('cloth','black','gem','brown','leather','brown','secondary','black','trim','silver')
      AND BINARY costume.characterProfile = 'leather-work-apron' AND BINARY design.id = 'leather-work-apron' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '5d3d1d208cb01e0f11f1587d8d80807d34bb98dceb723f04c8f42e933d612b8e')
  )
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'deck-warden-coat', 'Deck Warden Coat', 'Black segmented panels with brown fastenings and gold trim.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'CHEST', 'SELF', design.image, design.id, 'black',
  JSON_OBJECT('cloth','black','leather','brown','metal','brown','secondary','black','trim','gold'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'sleeved-segmented-cuirass' AND BINARY design.id = 'sleeved-segmented-cuirass' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'e9b2e9b6930b1bb78909cac8b8697ac56b42112eef0b74e6296f898db3cfed5b'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'deck-warden-hood', 'Deck Warden Hood', 'A black hood lined with sea blue cloth.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'HEAD', 'SELF', design.image, design.id, 'black',
  JSON_OBJECT('cloth','black','secondary','blue','trim','blue'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'rounded-hood' AND BINARY design.id = 'rounded-hood' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '41948f4eca30a1cf673075fa72ea16810b1411af648efde3fbf7e41535c0761b'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'deck-warden-tabard', 'Deck Warden Tabard', 'A blue tabard edged in black and secured with brown leather.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'WAIST', 'SELF', design.image, design.id, 'blue',
  JSON_OBJECT('cloth','blue','leather','brown','secondary','blue','trim','black'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'draped-field-tabard' AND BINARY design.id = 'draped-field-tabard' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'd06bc47355de86ac086ac1cb571de79eb27756de51d32e6ee9f0a96d28d2ff62'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'deck-warden-trousers', 'Deck Warden Trousers', 'Black panelled trousers with bronze fittings.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'LEGS', 'SELF', design.image, design.id, 'black',
  JSON_OBJECT('cloth','black','secondary','black','leather','black','metal','brown'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'panelled-field-trousers' AND BINARY design.id = 'panelled-field-trousers' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '1ca54c882dc2ae9235588254b2486582aa08349d3c947852aa27446e0019b36a'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'deck-warden-boots', 'Deck Warden Boots', 'Black leather boots with dark cloth panels.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'FEET', 'SELF', design.image, design.id, 'black',
  JSON_OBJECT('cloth','black','leather','black'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'shoes-9c8907d1e0' AND BINARY design.id = 'shoes-9c8907d1e0' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '0417c6711ca95286facc5da6bf83b10d36e0b45173c927212c00f64fbc239eaa'
ON DUPLICATE KEY UPDATE id = Item.id;

-- Preserve staff choices and only dress verified AI accounts with unchanged artwork.
INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id IN ('deck-warden-coat', 'deck-warden-hood', 'deck-warden-tabard', 'deck-warden-trousers', 'deck-warden-boots')
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId IN (
    'q3ZuQQ52cIyB6cpTGH8lA', '_MWGqy_lu7mNopka9nm3d', '0LON_CwaUuXj4EYL7BtxS', '1iJF8VBietrfvxJd_ZhFS',
    '3qlQV9EAnTZldvyhv3YnM', '5U0WgIrowP6HdP5DrrxBS', '5z1MpmR9JC4StefFEDUuM', 'B41DtMALbOTpL82thkBZu',
    'IJNhy83uB5Lc3sqn6Iqcr', 'jqxu13kNHhfNY-NF68Ftb', 'JZJTEc0mh389UmMcxcarK', 'kw5VgfWtdfOZkPY5r1eZg',
    'LxHfxzLOoTyktwRYdW8F6', 'LZiunyinw9ScK3mh9HiR2', 'mm3C1bhpSuturfXR1hyPS', 'MVy7rX2FW9mvGQJNXUKCH',
    'N3E3C6MGgVYql2pTvpuGf', 'pndCf5CeoeYwHZKUD3NuD', 'qCIur1yRxxbqXhVigb-kz', 'RWaARMwmG6pbM5is6m14e',
    'tAIANvBBijQ-TSUzkVwek', 'texZaFi42S3EvJZBwQ8cd', 'veKt6fjJqqdDBRJyYiTOT', 'Ys9d_kNoBoVaAsFfh6_DN',
    'z6FMqnPG0UL0eIXqxwf95')
  AND actor.isAi = TRUE AND actor.isSummon = FALSE AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-texZaFi42S3EvJZBwQ8cd-main-eded2d557ed1.webp'
  AND costume.itemType = 'COSMETIC' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND (
    (BINARY costume.id = 'deck-warden-coat' AND BINARY costume.name = 'Deck Warden Coat' AND costume.slot = 'CHEST'
      AND costume.characterColor = 'black' AND costume.characterMaterialColors = JSON_OBJECT('cloth','black','leather','brown','metal','brown','secondary','black','trim','gold')
      AND BINARY costume.characterProfile = 'sleeved-segmented-cuirass' AND BINARY design.id = 'sleeved-segmented-cuirass' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'e9b2e9b6930b1bb78909cac8b8697ac56b42112eef0b74e6296f898db3cfed5b')
    OR (BINARY costume.id = 'deck-warden-hood' AND BINARY costume.name = 'Deck Warden Hood' AND costume.slot = 'HEAD'
      AND costume.characterColor = 'black' AND costume.characterMaterialColors = JSON_OBJECT('cloth','black','secondary','blue','trim','blue')
      AND BINARY costume.characterProfile = 'rounded-hood' AND BINARY design.id = 'rounded-hood' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '41948f4eca30a1cf673075fa72ea16810b1411af648efde3fbf7e41535c0761b')
    OR (BINARY costume.id = 'deck-warden-tabard' AND BINARY costume.name = 'Deck Warden Tabard' AND costume.slot = 'WAIST'
      AND costume.characterColor = 'blue' AND costume.characterMaterialColors = JSON_OBJECT('cloth','blue','leather','brown','secondary','blue','trim','black')
      AND BINARY costume.characterProfile = 'draped-field-tabard' AND BINARY design.id = 'draped-field-tabard' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'd06bc47355de86ac086ac1cb571de79eb27756de51d32e6ee9f0a96d28d2ff62')
    OR (BINARY costume.id = 'deck-warden-trousers' AND BINARY costume.name = 'Deck Warden Trousers' AND costume.slot = 'LEGS'
      AND costume.characterColor = 'black' AND costume.characterMaterialColors = JSON_OBJECT('cloth','black','secondary','black','leather','black','metal','brown')
      AND BINARY costume.characterProfile = 'panelled-field-trousers' AND BINARY design.id = 'panelled-field-trousers' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '1ca54c882dc2ae9235588254b2486582aa08349d3c947852aa27446e0019b36a')
    OR (BINARY costume.id = 'deck-warden-boots' AND BINARY costume.name = 'Deck Warden Boots' AND costume.slot = 'FEET'
      AND costume.characterColor = 'black' AND costume.characterMaterialColors = JSON_OBJECT('cloth','black','leather','black')
      AND BINARY costume.characterProfile = 'shoes-9c8907d1e0' AND BINARY design.id = 'shoes-9c8907d1e0' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '0417c6711ca95286facc5da6bf83b10d36e0b45173c927212c00f64fbc239eaa')
  )
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

-- Alternate dyes reuse the same garments without introducing purchasable inventory.
INSERT INTO ItemVariant (id, itemId, name, image, costType, cost, characterColor, characterMaterialColors)
SELECT outfit.dyeId, garment.id, 'Night Watch', garment.image, 'MONEY', 0, 'black', CAST(outfit.palette AS JSON)
FROM (
    SELECT 'deck-warden-coat' AS parentId, 'CHEST' AS positionName, 'night-watch-coat' AS dyeId,
      'Deck Warden Coat' AS parentName, 'black' AS baseColor, JSON_OBJECT('cloth','black','leather','brown','metal','brown','secondary','black','trim','gold') AS basePalette,
      'sleeved-segmented-cuirass' AS profileId, 'e9b2e9b6930b1bb78909cac8b8697ac56b42112eef0b74e6296f898db3cfed5b' AS digest,
      JSON_OBJECT('cloth','black','leather','black','metal','silver','secondary','black','trim','silver') AS palette
    UNION ALL
    SELECT 'deck-warden-tabard' AS parentId, 'WAIST' AS positionName, 'night-watch-tabard' AS dyeId,
      'Deck Warden Tabard' AS parentName, 'blue' AS baseColor, JSON_OBJECT('cloth','blue','leather','brown','secondary','blue','trim','black') AS basePalette,
      'draped-field-tabard' AS profileId, 'd06bc47355de86ac086ac1cb571de79eb27756de51d32e6ee9f0a96d28d2ff62' AS digest,
      JSON_OBJECT('cloth','black','leather','black','secondary','black','trim','silver') AS palette
    UNION ALL
    SELECT 'deck-warden-trousers' AS parentId, 'LEGS' AS positionName, 'night-watch-trousers' AS dyeId,
      'Deck Warden Trousers' AS parentName, 'black' AS baseColor, JSON_OBJECT('cloth','black','leather','black','metal','brown','secondary','black') AS basePalette,
      'panelled-field-trousers' AS profileId, '1ca54c882dc2ae9235588254b2486582aa08349d3c947852aa27446e0019b36a' AS digest,
      JSON_OBJECT('cloth','black','leather','black','metal','gray','secondary','black') AS palette
    UNION ALL
    SELECT 'deck-warden-boots' AS parentId, 'FEET' AS positionName, NULL AS dyeId,
      'Deck Warden Boots' AS parentName, 'black' AS baseColor, JSON_OBJECT('cloth','black','leather','black') AS basePalette,
      'shoes-9c8907d1e0' AS profileId, '0417c6711ca95286facc5da6bf83b10d36e0b45173c927212c00f64fbc239eaa' AS digest,
      NULL AS palette
  ) AS outfit
INNER JOIN Item AS garment ON garment.id = outfit.parentId AND BINARY garment.id = BINARY outfit.parentId
INNER JOIN GameAsset AS design ON design.id = garment.characterProfile
  AND BINARY design.id = BINARY outfit.profileId AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = BINARY outfit.digest
WHERE outfit.dyeId IS NOT NULL AND garment.itemType = 'COSMETIC' AND garment.slot = outfit.positionName
  AND BINARY garment.name = BINARY outfit.parentName AND garment.characterColor = outfit.baseColor
  AND garment.characterMaterialColors = CAST(outfit.basePalette AS JSON)
  AND BINARY garment.characterProfile = BINARY outfit.profileId
  AND garment.inShop = FALSE AND garment.hidden = FALSE AND garment.preventBattleUsage = TRUE
  AND garment.canBeTraded = FALSE AND garment.effects = JSON_ARRAY()
ON DUPLICATE KEY UPDATE id = ItemVariant.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId, variantId)
SELECT actor.userId, garment.slot, garment.id, dye.id
FROM (
    SELECT 'deck-warden-coat' AS parentId, 'CHEST' AS positionName, 'night-watch-coat' AS dyeId,
      'Deck Warden Coat' AS parentName, 'black' AS baseColor, JSON_OBJECT('cloth','black','leather','brown','metal','brown','secondary','black','trim','gold') AS basePalette,
      'sleeved-segmented-cuirass' AS profileId, 'e9b2e9b6930b1bb78909cac8b8697ac56b42112eef0b74e6296f898db3cfed5b' AS digest,
      JSON_OBJECT('cloth','black','leather','black','metal','silver','secondary','black','trim','silver') AS palette
    UNION ALL
    SELECT 'deck-warden-tabard' AS parentId, 'WAIST' AS positionName, 'night-watch-tabard' AS dyeId,
      'Deck Warden Tabard' AS parentName, 'blue' AS baseColor, JSON_OBJECT('cloth','blue','leather','brown','secondary','blue','trim','black') AS basePalette,
      'draped-field-tabard' AS profileId, 'd06bc47355de86ac086ac1cb571de79eb27756de51d32e6ee9f0a96d28d2ff62' AS digest,
      JSON_OBJECT('cloth','black','leather','black','secondary','black','trim','silver') AS palette
    UNION ALL
    SELECT 'deck-warden-trousers' AS parentId, 'LEGS' AS positionName, 'night-watch-trousers' AS dyeId,
      'Deck Warden Trousers' AS parentName, 'black' AS baseColor, JSON_OBJECT('cloth','black','leather','black','metal','brown','secondary','black') AS basePalette,
      'panelled-field-trousers' AS profileId, '1ca54c882dc2ae9235588254b2486582aa08349d3c947852aa27446e0019b36a' AS digest,
      JSON_OBJECT('cloth','black','leather','black','metal','gray','secondary','black') AS palette
    UNION ALL
    SELECT 'deck-warden-boots' AS parentId, 'FEET' AS positionName, NULL AS dyeId,
      'Deck Warden Boots' AS parentName, 'black' AS baseColor, JSON_OBJECT('cloth','black','leather','black') AS basePalette,
      'shoes-9c8907d1e0' AS profileId, '0417c6711ca95286facc5da6bf83b10d36e0b45173c927212c00f64fbc239eaa' AS digest,
      NULL AS palette
  ) AS outfit
INNER JOIN Item AS garment ON garment.id = outfit.parentId AND BINARY garment.id = BINARY outfit.parentId
INNER JOIN GameAsset AS design ON design.id = garment.characterProfile
  AND BINARY design.id = BINARY outfit.profileId AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = BINARY outfit.digest
LEFT JOIN ItemVariant AS dye ON dye.id = outfit.dyeId AND BINARY dye.id = BINARY outfit.dyeId
  AND BINARY dye.itemId = BINARY garment.id AND dye.characterProfile IS NULL
  AND BINARY dye.name = 'Night Watch' AND dye.costType = 'MONEY' AND dye.cost = 0 AND dye.requiredItemId IS NULL
  AND dye.characterColor = 'black' AND dye.characterMaterialColors = CAST(outfit.palette AS JSON)
INNER JOIN UserData AS actor ON actor.userId IN (
    '1d5_FyPFnRyYSLw7Kyfgd', 'd6g0mOM7RBSsYI1hrUVT9', 'EDahtVzQ1TbDY1PuKOoMB',
    'j3oNQLeCMEkrU6rH070eF', 'jS-toGkHmQBKdVo2fuGwb', 'kFOlHF2wGCEtG1RGGRSWt',
    'OgRMrc8ZUY3GDqkTlWug8', 'RCyyhNmDmJq3xZAAItnG7', 'sJWVO5fFgmUWJ0NB8bSgm')
WHERE actor.isAi = TRUE AND actor.isSummon = FALSE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-d6g0mOM7RBSsYI1hrUVT9-main-ae7a2d4e4029.webp'
  AND garment.itemType = 'COSMETIC' AND garment.slot = outfit.positionName
  AND BINARY garment.name = BINARY outfit.parentName AND garment.characterColor = outfit.baseColor
  AND garment.characterMaterialColors = CAST(outfit.basePalette AS JSON)
  AND BINARY garment.characterProfile = BINARY outfit.profileId
  AND garment.inShop = FALSE AND garment.hidden = FALSE AND garment.preventBattleUsage = TRUE
  AND garment.canBeTraded = FALSE AND garment.effects = JSON_ARRAY()
  AND (outfit.dyeId IS NULL OR dye.id IS NOT NULL)
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

-- Fit existing enemy-only waist items without changing their combat or reward data.
UPDATE Item AS sash
INNER JOIN UserItem AS worn ON worn.itemId = sash.id AND worn.equipped = 'WAIST' AND worn.quantity > 0
INNER JOIN UserData AS actor ON actor.userId = worn.userId AND actor.isAi = TRUE
INNER JOIN GameAsset AS design ON design.id = 'sash'
SET sash.characterProfile = design.id, sash.characterColor = 'brown',
    sash.characterMaterialColors = JSON_OBJECT('cloth','brown','secondary','black','leather','brown','trim','black')
WHERE sash.id = 'Rj9kQ4rq-xU9ezJfQkIMe' AND BINARY sash.id = 'Rj9kQ4rq-xU9ezJfQkIMe'
  AND BINARY sash.name = 'Houndmaster''s Sash' AND sash.hidden = TRUE AND sash.inShop = FALSE
  AND sash.slot = 'WAIST' AND sash.itemType = 'ARMOR'
  AND sash.characterProfile IS NULL AND sash.characterColor IS NULL AND sash.characterMaterialColors IS NULL
  AND BINARY actor.userId = 'pAaX2OHLq10nv3Stm3UZl'
  AND BINARY actor.avatar = 'https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz5ShLwG3k4sAT0ftkQShaR5EpVFJWLueXM6co'
  AND BINARY design.id = 'sash' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '268b9eb523fd6c3f613b5ef11d6671f15da090132bf8848adf84a4d5c21626c1';

UPDATE Item AS sash
INNER JOIN UserItem AS worn ON worn.itemId = sash.id AND worn.equipped = 'WAIST' AND worn.quantity > 0
INNER JOIN UserData AS actor ON actor.userId = worn.userId AND actor.isAi = TRUE
INNER JOIN GameAsset AS design ON design.id = 'ragged-guard-sash'
SET sash.characterProfile = design.id, sash.characterColor = 'black',
    sash.characterMaterialColors = JSON_OBJECT('cloth','black','secondary','red','leather','red','trim','gray')
WHERE sash.id = '1ol3foKQE3WxQrCqJzYGF' AND BINARY sash.id = '1ol3foKQE3WxQrCqJzYGF'
  AND BINARY sash.name = 'Gatemaster''s Sash' AND sash.hidden = TRUE AND sash.inShop = FALSE
  AND sash.slot = 'WAIST' AND sash.itemType = 'ARMOR'
  AND sash.characterProfile IS NULL AND sash.characterColor IS NULL AND sash.characterMaterialColors IS NULL
  AND BINARY actor.userId = 'kKCxwHPGp72xtKJ84iak-'
  AND BINARY actor.avatar = 'https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzPdc6U4YLO23pR7lfVXK58YSMqjdWDakGBhJA'
  AND BINARY design.id = 'ragged-guard-sash' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '32a59ae4ab30694c003ce6998ba044bfea26c0cdf823247e4b0acf0d0886cbd6';

UPDATE Item AS sash
INNER JOIN UserItem AS worn ON worn.itemId = sash.id AND worn.equipped = 'WAIST' AND worn.quantity > 0
INNER JOIN UserData AS actor ON actor.userId = worn.userId AND actor.isAi = TRUE
INNER JOIN GameAsset AS design ON design.id = 'ragged-guard-sash'
SET sash.characterProfile = design.id, sash.characterColor = 'red',
    sash.characterMaterialColors = JSON_OBJECT('cloth','red','secondary','black','leather','red','trim','gold')
WHERE sash.id = 'uOghlR4lpU3gz2lIy44CI' AND BINARY sash.id = 'uOghlR4lpU3gz2lIy44CI'
  AND BINARY sash.name = 'Demon Priest''s Sash' AND sash.hidden = TRUE AND sash.inShop = FALSE
  AND sash.slot = 'WAIST' AND sash.itemType = 'ARMOR'
  AND sash.characterProfile IS NULL AND sash.characterColor IS NULL AND sash.characterMaterialColors IS NULL
  AND BINARY actor.userId = 'Mcuibd-BSYHdiqoLmDQL9'
  AND BINARY actor.avatar = 'https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzWyyfGIFZQxhTPKCRS8zq7UrL0mGONAeDwiMv'
  AND BINARY design.id = 'ragged-guard-sash' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '32a59ae4ab30694c003ce6998ba044bfea26c0cdf823247e4b0acf0d0886cbd6';

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'spiral-field-wrap', 'Spiral Field Wrap', 'A dark cross-wrap with split brown panels and a gold spiral.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'CHEST', 'SELF', design.image, design.id, 'black',
  JSON_OBJECT('cloth','black','secondary','brown','trim','black','leather','brown','gem','gold'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'spiral-scout-wrap' AND BINARY design.id = 'spiral-scout-wrap' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '3f024437fb4b6c54f333ec72dfeea6d8e171fd2b4e14efcf24038411bb7e68d5'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'spiral-field-wrap'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId IN ('z-GRVaZZ6NG_FCig4UwhD', '_YNqmh1xbL43c_aXS2ehP', '0Jf6KNZgKQWtVGUzFkpnk')
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND ((BINARY actor.userId = 'z-GRVaZZ6NG_FCig4UwhD' AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-z-GRVaZZ6NG_FCig4UwhD-main-9230149bf0d5.webp')
    OR (BINARY actor.userId = '_YNqmh1xbL43c_aXS2ehP' AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-_YNqmh1xbL43c_aXS2ehP-main-a4e9eeeef4bb.webp')
    OR (BINARY actor.userId = '0Jf6KNZgKQWtVGUzFkpnk' AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-0Jf6KNZgKQWtVGUzFkpnk-main-ad99cd83a31d.webp'))
  AND BINARY costume.id = 'spiral-field-wrap' AND BINARY costume.name = 'Spiral Field Wrap'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'CHEST' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'black'
  AND costume.characterMaterialColors = JSON_OBJECT('cloth','black','secondary','brown','trim','black','leather','brown','gem','gold')
  AND BINARY costume.characterProfile = 'spiral-scout-wrap' AND BINARY design.id = 'spiral-scout-wrap' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '3f024437fb4b6c54f333ec72dfeea6d8e171fd2b4e14efcf24038411bb7e68d5'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'deck-warden-coat'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId IN ('09gLgh9sCtshISC0dvpka', 'Q6QjSoH6d1SabfQOLb12-', 'qQn9h2FY3GUUqgaFIRAuf')
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND ((BINARY actor.userId = '09gLgh9sCtshISC0dvpka' AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/NZKVM_yx5ZHfXSRvzYvX4.webp')
    OR (BINARY actor.userId = 'Q6QjSoH6d1SabfQOLb12-' AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/VShwDbcrioVMHPyaxQXu-.webp')
    OR (BINARY actor.userId = 'qQn9h2FY3GUUqgaFIRAuf' AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/_UkBt5Mh77IUp6GOh-cUT.webp'))
  AND costume.itemType = 'COSMETIC' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND (BINARY costume.id = 'deck-warden-coat' AND BINARY costume.name = 'Deck Warden Coat' AND costume.slot = 'CHEST'
      AND costume.characterColor = 'black' AND costume.characterMaterialColors = JSON_OBJECT('cloth','black','leather','brown','metal','brown','secondary','black','trim','gold')
      AND BINARY costume.characterProfile = 'sleeved-segmented-cuirass' AND BINARY design.id = 'sleeved-segmented-cuirass' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'e9b2e9b6930b1bb78909cac8b8697ac56b42112eef0b74e6296f898db3cfed5b')
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'reed-travel-hat', 'Reed Travel Hat', 'A broad brown travel hat with a gold rim.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'HEAD', 'SELF', design.image, design.id, 'brown',
  JSON_OBJECT('cloth','brown','trim','gold','leather','brown'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'conical-travel-hat' AND BINARY design.id = 'conical-travel-hat' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '39c501a63a764a25d8712717b3deccccd0097f0585439b17ab8d45fbe24ac5c1'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'reed-travel-hat'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId IN ('YjFWldMKZ3HrNYLJRYOBH', 'sxd1f3plxebhw4km47pgn4k4')
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND ((BINARY actor.userId = 'YjFWldMKZ3HrNYLJRYOBH' AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-YjFWldMKZ3HrNYLJRYOBH-main-aa597564d23e.webp')
    OR (BINARY actor.userId = 'sxd1f3plxebhw4km47pgn4k4' AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-sxd1f3plxebhw4km47pgn4k4-main-6c6cfeb5b958.webp'))
  AND BINARY costume.id = 'reed-travel-hat' AND BINARY costume.name = 'Reed Travel Hat'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'HEAD' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'brown'
  AND costume.characterMaterialColors = JSON_OBJECT('cloth','brown','trim','gold','leather','brown')
  AND BINARY costume.characterProfile = 'conical-travel-hat' AND BINARY design.id = 'conical-travel-hat' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '39c501a63a764a25d8712717b3deccccd0097f0585439b17ab8d45fbe24ac5c1'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'masquerade-coat', 'Masquerade Coat', 'A black court coat with red lapels and gold detailing.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'CHEST', 'SELF', design.image, design.id, 'black',
  JSON_OBJECT('cloth','black','leather','black','metal','gold','secondary','red','trim','gold'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'court-coat' AND BINARY design.id = 'court-coat' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '1cace9ca7ebefe818b43ac94a359e91ad475c19a6a8373f45c8ccdcca442c12f'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO ItemVariant (id, itemId, name, image, costType, cost, characterColor, characterMaterialColors)
SELECT outfit.dyeId, garment.id, 'Crimson', garment.image, 'MONEY', 0, 'red', CAST(outfit.palette AS JSON)
FROM (
    SELECT 'masquerade-coat' AS parentId, 'Masquerade Coat' AS parentName, 'herald-coat' AS dyeId,
      'court-coat' AS profileId, '1cace9ca7ebefe818b43ac94a359e91ad475c19a6a8373f45c8ccdcca442c12f' AS digest,
      JSON_OBJECT('cloth','black','leather','black','metal','gold','secondary','red','trim','gold') AS basePalette,
      JSON_OBJECT('cloth','red','leather','black','metal','gold','secondary','black','trim','gold') AS palette
    UNION ALL
    SELECT 'foundry-work-apron' AS parentId, 'Foundry Work Apron' AS parentName, 'cellarer-apron' AS dyeId,
      'leather-work-apron' AS profileId, '5d3d1d208cb01e0f11f1587d8d80807d34bb98dceb723f04c8f42e933d612b8e' AS digest,
      JSON_OBJECT('cloth','black','gem','brown','leather','brown','secondary','black','trim','silver') AS basePalette,
      JSON_OBJECT('cloth','red','gem','brown','leather','brown','secondary','black','trim','gold') AS palette
) AS outfit
INNER JOIN Item AS garment ON garment.id = outfit.parentId AND BINARY garment.id = BINARY outfit.parentId
INNER JOIN GameAsset AS design ON design.id = garment.characterProfile
  AND BINARY design.id = BINARY outfit.profileId AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = BINARY outfit.digest
WHERE garment.itemType = 'COSMETIC' AND garment.slot = 'CHEST'
  AND BINARY garment.name = BINARY outfit.parentName AND garment.characterColor = 'black'
  AND garment.characterMaterialColors = CAST(outfit.basePalette AS JSON)
  AND BINARY garment.characterProfile = BINARY outfit.profileId
  AND garment.inShop = FALSE AND garment.hidden = FALSE AND garment.preventBattleUsage = TRUE
  AND garment.canBeTraded = FALSE AND garment.effects = JSON_ARRAY()
ON DUPLICATE KEY UPDATE id = ItemVariant.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId, variantId)
SELECT actor.userId, garment.slot, garment.id, dye.id
FROM (
    SELECT 'masquerade-coat' AS parentId, 'Masquerade Coat' AS parentName, NULL AS dyeId,
      'court-coat' AS profileId, '1cace9ca7ebefe818b43ac94a359e91ad475c19a6a8373f45c8ccdcca442c12f' AS digest,
      JSON_OBJECT('cloth','black','leather','black','metal','gold','secondary','red','trim','gold') AS basePalette,
      NULL AS palette,
      '1zEgkU9zAeIyOpxu1GPto' AS actorId, 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-1zEgkU9zAeIyOpxu1GPto-main-27c9c15a089a.webp' AS portrait
    UNION ALL
    SELECT 'masquerade-coat' AS parentId, 'Masquerade Coat' AS parentName, 'herald-coat' AS dyeId,
      'court-coat' AS profileId, '1cace9ca7ebefe818b43ac94a359e91ad475c19a6a8373f45c8ccdcca442c12f' AS digest,
      JSON_OBJECT('cloth','black','leather','black','metal','gold','secondary','red','trim','gold') AS basePalette,
      JSON_OBJECT('cloth','red','leather','black','metal','gold','secondary','black','trim','gold') AS palette,
      'rd192n7iA32QKYWJD6o93' AS actorId, 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-rd192n7iA32QKYWJD6o93-main-d45b635239f2.webp' AS portrait
    UNION ALL
    SELECT 'foundry-work-apron' AS parentId, 'Foundry Work Apron' AS parentName, 'cellarer-apron' AS dyeId,
      'leather-work-apron' AS profileId, '5d3d1d208cb01e0f11f1587d8d80807d34bb98dceb723f04c8f42e933d612b8e' AS digest,
      JSON_OBJECT('cloth','black','gem','brown','leather','brown','secondary','black','trim','silver') AS basePalette,
      JSON_OBJECT('cloth','red','gem','brown','leather','brown','secondary','black','trim','gold') AS palette,
      'fHo_dn7STwHkDe4_4geXp' AS actorId, 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-fHo_dn7STwHkDe4_4geXp-main-f5d76b7b932a.webp' AS portrait
) AS outfit
INNER JOIN Item AS garment ON garment.id = outfit.parentId AND BINARY garment.id = BINARY outfit.parentId
INNER JOIN GameAsset AS design ON design.id = garment.characterProfile
  AND BINARY design.id = BINARY outfit.profileId AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = BINARY outfit.digest
INNER JOIN UserData AS actor ON actor.userId = outfit.actorId AND BINARY actor.userId = BINARY outfit.actorId
LEFT JOIN ItemVariant AS dye ON dye.id = outfit.dyeId AND BINARY dye.id = BINARY outfit.dyeId
  AND BINARY dye.itemId = BINARY garment.id AND dye.characterProfile IS NULL
  AND BINARY dye.name = 'Crimson' AND dye.costType = 'MONEY' AND dye.cost = 0 AND dye.requiredItemId IS NULL
  AND dye.characterColor = 'red' AND dye.characterMaterialColors = CAST(outfit.palette AS JSON)
WHERE actor.isAi = TRUE AND actor.isSummon = FALSE AND BINARY actor.avatar = BINARY outfit.portrait
  AND garment.itemType = 'COSMETIC' AND garment.slot = 'CHEST'
  AND BINARY garment.name = BINARY outfit.parentName AND garment.characterColor = 'black'
  AND garment.characterMaterialColors = CAST(outfit.basePalette AS JSON)
  AND BINARY garment.characterProfile = BINARY outfit.profileId
  AND garment.inShop = FALSE AND garment.hidden = FALSE AND garment.preventBattleUsage = TRUE
  AND garment.canBeTraded = FALSE AND garment.effects = JSON_ARRAY()
  AND (outfit.dyeId IS NULL OR dye.id IS NOT NULL)
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'cinder-watch-mail', 'Cinder Watch Mail', 'Dark layered armor with ember trim.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'CHEST', 'SELF', design.image, design.id, 'cinder',
  JSON_OBJECT('cloth','cinder','metal','cinder-iron','leather','black','trim','ember','gem','ember'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'cinder-mail' AND BINARY design.id = 'cinder-mail' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'dfe9b64346a044d2742781184377b1e7d2df577f92f011db043ad1ba0ab23afd'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'cinder-watch-mail'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId IN ('Q1ufQB8unfxIqkoGmRjuj', '5NelTeyn5V54f907iQH2w', 'HMFa6Mu3XNvKBXvDH3-0K', 'Zap3M6sNddUf3G5YXAzqA', '2r5LghYdi8AjThUJ4EvEU')
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND ((BINARY actor.userId = 'Q1ufQB8unfxIqkoGmRjuj' AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Q1ufQB8unfxIqkoGmRjuj-main-b61bc6509ad7.webp')
    OR (BINARY actor.userId = '5NelTeyn5V54f907iQH2w' AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-5NelTeyn5V54f907iQH2w-main-598d1a9fff71.webp')
    OR (BINARY actor.userId = 'HMFa6Mu3XNvKBXvDH3-0K' AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-HMFa6Mu3XNvKBXvDH3-0K-main-7e9af83eb0b0.webp')
    OR (BINARY actor.userId = 'Zap3M6sNddUf3G5YXAzqA' AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Zap3M6sNddUf3G5YXAzqA-main-3a3d7ab95bf9.webp')
    OR (BINARY actor.userId = '2r5LghYdi8AjThUJ4EvEU' AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-2r5LghYdi8AjThUJ4EvEU-main-281218bd810b.webp'))
  AND BINARY costume.id = 'cinder-watch-mail' AND BINARY costume.name = 'Cinder Watch Mail'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'CHEST' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'cinder'
  AND costume.characterMaterialColors = JSON_OBJECT('cloth','cinder','metal','cinder-iron','leather','black','trim','ember','gem','ember')
  AND BINARY costume.characterProfile = 'cinder-mail' AND BINARY design.id = 'cinder-mail' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'dfe9b64346a044d2742781184377b1e7d2df577f92f011db043ad1ba0ab23afd'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'sunlit-cuirass', 'Sunlit Cuirass', 'Overlapping gold plates over a blue collar.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'CHEST', 'SELF', design.image, design.id, 'gold',
  JSON_OBJECT('cloth','blue','metal','gold','secondary','blue','leather','brown','trim','brown','gem','blue'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'lapped-guard-cuirass' AND BINARY design.id = 'lapped-guard-cuirass' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '050cdb61014da794e938d0616fecce47aa8950c84f457e1fb36fbebe4f693a57'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'sunlit-cuirass'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId = 'yWmaHQTYMsvqZpChkoqKz' AND BINARY actor.userId = 'yWmaHQTYMsvqZpChkoqKz'
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-yWmaHQTYMsvqZpChkoqKz-main-f20427d3ec7c.webp'
  AND BINARY costume.id = 'sunlit-cuirass' AND BINARY costume.name = 'Sunlit Cuirass'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'CHEST' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'gold'
  AND costume.characterMaterialColors = JSON_OBJECT('cloth','blue','metal','gold','secondary','blue','leather','brown','trim','brown','gem','blue')
  AND BINARY costume.characterProfile = 'lapped-guard-cuirass' AND BINARY design.id = 'lapped-guard-cuirass' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '050cdb61014da794e938d0616fecce47aa8950c84f457e1fb36fbebe4f693a57'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('linen-wrappings', 'Linen wrappings', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvfXgUxEmSnXwslYEpV1yOeNL8gMtqhjPdf36', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3KxbVf8pYHJX5rdkUTfOKtvu2eGIELmSWqBx","sha256":"d6d3e489149d918242ab2430633b36804c9f1e232cd9e12b3000287b4d678796","bytes":1857,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('linen-visage', 'Linen visage', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8BeRiFIkkp45TvAnoIBa0rtCf1lbyXYjVKQ2', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjrsXevw4XzPI8f1v96qBot0Q3wsUp2nxu7SM","sha256":"39d35d6156cb8b1838d214051f10b1aa6eec391f3fd4d729f832cd5a2a74cb15","bytes":1562,"category":"head","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('cooper-regalia', 'Cooper regalia', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjYrsEw4XzPI8f1v96qBot0Q3wsUp2nxu7SMb', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6eyUotRDfT5pyNCaUruzhPtAJqb8Kj9mc1nl","sha256":"515c0941388cb97057fda677c427595c0af6ff65967d5328bd43b29f01a5dcdf","bytes":1636,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('cask-visage', 'Cask visage', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0CmqwDgrYldRWJcD6vE10SjNsXHeA9pVMfQi', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH4URNhQvYURJhgs76VZtf9wxpMa13Cq0iOnr","sha256":"5d39e52e3e27fc6e0dfa8ef26c328bf73ff111e676cb82c8587c4e16e4c5a6ac","bytes":1609,"category":"head","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'cellar-stave-regalia', 'Cellar Stave Regalia', 'A suit of oak staves bound with iron hoops over indigo cloth.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'CHEST', 'SELF', design.image, design.id, 'oak',
  JSON_OBJECT('cloth','indigo','metal','hoops','wood','oak','trim','brass','secondary','crimson'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'cooper-regalia' AND BINARY design.id = 'cooper-regalia' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '515c0941388cb97057fda677c427595c0af6ff65967d5328bd43b29f01a5dcdf'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'cellar-stave-regalia'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
INNER JOIN GameAsset AS face ON face.id = 'cask-visage'
WHERE actor.userId = 'bkncKN-sTAXeXbcdbaqG_' AND BINARY actor.userId = 'bkncKN-sTAXeXbcdbaqG_'
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-bkncKN-sTAXeXbcdbaqG_-main-fc89ab2aee37.webp'
  AND BINARY face.id = 'cask-visage' AND face.type = 'CHARACTER' AND face.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(face.characterManifest, '$.sha256')) = '5d39e52e3e27fc6e0dfa8ef26c328bf73ff111e676cb82c8587c4e16e4c5a6ac'
  AND BINARY costume.id = 'cellar-stave-regalia' AND BINARY costume.name = 'Cellar Stave Regalia'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'CHEST' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'oak'
  AND costume.characterMaterialColors = JSON_OBJECT('cloth','indigo','metal','hoops','wood','oak','trim','brass','secondary','crimson')
  AND BINARY costume.characterProfile = 'cooper-regalia' AND BINARY design.id = 'cooper-regalia' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '515c0941388cb97057fda677c427595c0af6ff65967d5328bd43b29f01a5dcdf'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'crypt-linen-wraps', 'Crypt Linen Wraps', 'Layers of weathered linen wound around the body.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'CHEST', 'SELF', design.image, design.id, 'linen',
  JSON_OBJECT('cloth','linen'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'linen-wrappings' AND BINARY design.id = 'linen-wrappings' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'd6d3e489149d918242ab2430633b36804c9f1e232cd9e12b3000287b4d678796'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'crypt-linen-wraps'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
INNER JOIN GameAsset AS face ON face.id = 'linen-visage'
WHERE actor.userId = 'ne75niX4whUEkou0bYcTC' AND BINARY actor.userId = 'ne75niX4whUEkou0bYcTC'
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ne75niX4whUEkou0bYcTC-main-b8443238b426.webp'
  AND BINARY face.id = 'linen-visage' AND face.type = 'CHARACTER' AND face.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(face.characterManifest, '$.sha256')) = '39d35d6156cb8b1838d214051f10b1aa6eec391f3fd4d729f832cd5a2a74cb15'
  AND BINARY costume.id = 'crypt-linen-wraps' AND BINARY costume.name = 'Crypt Linen Wraps'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'CHEST' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'linen'
  AND costume.characterMaterialColors = JSON_OBJECT('cloth','linen')
  AND BINARY costume.characterProfile = 'linen-wrappings' AND BINARY design.id = 'linen-wrappings' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'd6d3e489149d918242ab2430633b36804c9f1e232cd9e12b3000287b4d678796'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('votive-cuirass', 'Votive cuirass', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxMBFgNWZsq9k0Von5rUfP6OgQ2TyptCKHS4u', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZOcqtqraYQrBIUTu69nkMxWmS4ah0O7LVCp8","sha256":"2aabe0f8fb66037d4560ff20ab8391f76f1b303ac8f04f09acae86808f66407f","bytes":1610,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('chapel-helm', 'Chapel helm', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1zzx7pW6bo95WClq4K0wxZUmJcvThgdVenO3', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJm381GcHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","sha256":"c857b24b5958ad78348ca0a6f152d8b129f83eaf5d016fe8ca8b1556d4f80ab2","bytes":1585,"category":"headgear","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'votive-coat', 'Votive Coat', 'Dark plates with gilded locks and tiny candles at the shoulders.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'CHEST', 'SELF', design.image, design.id, 'obsidian',
  JSON_OBJECT('metal','obsidian','trim','gilt','cloth','rose'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'votive-cuirass' AND BINARY design.id = 'votive-cuirass' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '2aabe0f8fb66037d4560ff20ab8391f76f1b303ac8f04f09acae86808f66407f'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'votive-coat'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId = 'h51B5byN5pAWS3BOososr' AND BINARY actor.userId = 'h51B5byN5pAWS3BOososr'
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-h51B5byN5pAWS3BOososr-main-335608aa1d58.webp'
  AND BINARY costume.id = 'votive-coat' AND BINARY costume.name = 'Votive Coat'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'CHEST' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'obsidian'
  AND costume.characterMaterialColors = JSON_OBJECT('metal','obsidian','trim','gilt','cloth','rose')
  AND BINARY costume.characterProfile = 'votive-cuirass' AND BINARY design.id = 'votive-cuirass' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '2aabe0f8fb66037d4560ff20ab8391f76f1b303ac8f04f09acae86808f66407f'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'chapel-watch-helm', 'Chapel Watch Helm', 'A closed iron helm with five glowing slits and a gilded crown.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'HEAD', 'SELF', design.image, design.id, 'obsidian',
  JSON_OBJECT('metal','obsidian','trim','gilt'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'chapel-helm' AND BINARY design.id = 'chapel-helm' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'c857b24b5958ad78348ca0a6f152d8b129f83eaf5d016fe8ca8b1556d4f80ab2'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'chapel-watch-helm'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId = 'h51B5byN5pAWS3BOososr' AND BINARY actor.userId = 'h51B5byN5pAWS3BOososr'
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-h51B5byN5pAWS3BOososr-main-335608aa1d58.webp'
  AND BINARY costume.id = 'chapel-watch-helm' AND BINARY costume.name = 'Chapel Watch Helm'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'HEAD' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'obsidian'
  AND costume.characterMaterialColors = JSON_OBJECT('metal','obsidian','trim','gilt')
  AND BINARY costume.characterProfile = 'chapel-helm' AND BINARY design.id = 'chapel-helm' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'c857b24b5958ad78348ca0a6f152d8b129f83eaf5d016fe8ca8b1556d4f80ab2'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('echo-fan', 'Echo fan', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnxA3GimojJ0EqeDCvBrNmZaXVdY97gSpOWiA', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRy9gN50udmODoNtpa0FMcwI4k2Eq7nJhyvjl","sha256":"1c5a3c47129f901e3add117d143ef81366165130e497cf808cc50a1e2c0cb2f8","bytes":1513,"category":"headgear","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('hollow-sun-hood', 'Hollow sun hood', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpf48GwbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmaPXOdHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap","sha256":"1288e61487e564fe7f135b271a9998b857f82ad0d0c12e366accc1cb1e7be386","bytes":1706,"category":"headgear","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'hollow-sun-cowl', 'Hollow Sun Cowl', 'A deep blue cowl with a hollow face and a gilded crest.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'HEAD', 'SELF', design.image, design.id, 'midnight',
  JSON_OBJECT('metal','gilt','cloth','midnight','trim','rose','secondary','slate'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'hollow-sun-hood' AND BINARY design.id = 'hollow-sun-hood' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '1288e61487e564fe7f135b271a9998b857f82ad0d0c12e366accc1cb1e7be386'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'hollow-sun-cowl'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId = 'Zp0PnhIagkMf-2jyi5NbB' AND BINARY actor.userId = 'Zp0PnhIagkMf-2jyi5NbB'
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Zp0PnhIagkMf-2jyi5NbB-main-60e8e9dfeb26.webp'
  AND BINARY costume.id = 'hollow-sun-cowl' AND BINARY costume.name = 'Hollow Sun Cowl'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'HEAD' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'midnight'
  AND costume.characterMaterialColors = JSON_OBJECT('metal','gilt','cloth','midnight','trim','rose','secondary','slate')
  AND BINARY costume.characterProfile = 'hollow-sun-hood' AND BINARY design.id = 'hollow-sun-hood' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '1288e61487e564fe7f135b271a9998b857f82ad0d0c12e366accc1cb1e7be386'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'echo-fan-circlet', 'Echo Fan Circlet', 'A dark folding fan crowned with shimmering ice.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'HEAD', 'SELF', design.image, design.id, 'ice',
  JSON_OBJECT('metal','frame','cloth','ice','trim','frost','secondary','midnight'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'echo-fan' AND BINARY design.id = 'echo-fan' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '1c5a3c47129f901e3add117d143ef81366165130e497cf808cc50a1e2c0cb2f8'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'echo-fan-circlet'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId = 'fJLcH1mpB1XHHGtNWwvzD' AND BINARY actor.userId = 'fJLcH1mpB1XHHGtNWwvzD'
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/4Kd-UlQJzx1V62ibh0pc_.webp'
  AND BINARY costume.id = 'echo-fan-circlet' AND BINARY costume.name = 'Echo Fan Circlet'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'HEAD' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'ice'
  AND costume.characterMaterialColors = JSON_OBJECT('metal','frame','cloth','ice','trim','frost','secondary','midnight')
  AND BINARY costume.characterProfile = 'echo-fan' AND BINARY design.id = 'echo-fan' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '1c5a3c47129f901e3add117d143ef81366165130e497cf808cc50a1e2c0cb2f8'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO ItemVariant (id, itemId, name, image, costType, cost, characterColor, characterMaterialColors)
SELECT 'glasswright-fan', costume.id, 'Glasswright', costume.image, 'MONEY', 0, 'ice', JSON_OBJECT('metal','azure','cloth','ice','trim','frost','secondary','ice')
FROM Item AS costume
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE costume.id = 'echo-fan-circlet'
  AND BINARY costume.id = 'echo-fan-circlet' AND BINARY costume.name = 'Echo Fan Circlet'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'HEAD' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'ice'
  AND costume.characterMaterialColors = JSON_OBJECT('metal','frame','cloth','ice','trim','frost','secondary','midnight')
  AND BINARY costume.characterProfile = 'echo-fan' AND BINARY design.id = 'echo-fan' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '1c5a3c47129f901e3add117d143ef81366165130e497cf808cc50a1e2c0cb2f8'
ON DUPLICATE KEY UPDATE id = ItemVariant.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId, variantId)
SELECT actor.userId, costume.slot, costume.id, dye.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'echo-fan-circlet'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
INNER JOIN ItemVariant AS dye ON dye.id = 'glasswright-fan' AND BINARY dye.id = 'glasswright-fan'
  AND BINARY dye.itemId = BINARY costume.id AND dye.characterProfile IS NULL
  AND BINARY dye.name = 'Glasswright' AND dye.costType = 'MONEY' AND dye.cost = 0 AND dye.requiredItemId IS NULL
  AND dye.characterColor = 'ice' AND dye.characterMaterialColors = JSON_OBJECT('metal','azure','cloth','ice','trim','frost','secondary','ice')
WHERE actor.userId = 'H3pNj2qUWpMpVRINiH6Vn' AND BINARY actor.userId = 'H3pNj2qUWpMpVRINiH6Vn'
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/0Skp5PQiFhTfLt6UNO9a0.webp'
  AND BINARY costume.id = 'echo-fan-circlet' AND BINARY costume.name = 'Echo Fan Circlet'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'HEAD' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'ice'
  AND costume.characterMaterialColors = JSON_OBJECT('metal','frame','cloth','ice','trim','frost','secondary','midnight')
  AND BINARY costume.characterProfile = 'echo-fan' AND BINARY design.id = 'echo-fan' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '1c5a3c47129f901e3add117d143ef81366165130e497cf808cc50a1e2c0cb2f8'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('blossom-wheel', 'Blossom wheel', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnPqzCqmojJ0EqeDCvBrNmZaXVdY97gSpOWiA', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPNWzJDpKeUGyX2kj6u45AOQiSa1zYH0mqZoc","sha256":"db83a5c6f15ebdec6fc889a81f49c8e9010d0ae165e763c575119feb693401f3","bytes":1701,"category":"headgear","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('icebranch-crown', 'Icebranch crown', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz8ClCdemvaQu94EYJs8HpxVzofny6iPtbgCZ', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuWN1ytCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b","sha256":"9a266841d36b803d85ccea637d2f645b818882b42c70a99231a065cbb644474c","bytes":1663,"category":"headgear","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('thatch-hat', 'Woven straw hat', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJURWoCcILCIhwPniJ69VxpvAbTDWkOyGzS8rM', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCCq9Tp26OYrIJuNP1pvSyz29edFtKbngjRcA","sha256":"36f192bbc06ae93cbee2bfaa91cb764d7e2680ae70e502eaf3e7b7c6fbe6d68a","bytes":1722,"category":"headgear","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'harvest-travel-hat', 'Harvest Travel Hat', 'A woven straw hat with a ribbed brim and a dark fringe.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'HEAD', 'SELF', design.image, design.id, 'straw',
  JSON_OBJECT('cloth','straw','metal','reed','secondary','black'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'thatch-hat' AND BINARY design.id = 'thatch-hat' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '36f192bbc06ae93cbee2bfaa91cb764d7e2680ae70e502eaf3e7b7c6fbe6d68a'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'harvest-travel-hat'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId = 'z-5yOixqfgvxakGkP-2mE' AND BINARY actor.userId = 'z-5yOixqfgvxakGkP-2mE'
  AND actor.isAi = TRUE AND actor.isSummon = FALSE AND actor.inArena = TRUE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-z-5yOixqfgvxakGkP-2mE-main-b349f9771cb4.webp'
  AND BINARY costume.id = 'harvest-travel-hat' AND BINARY costume.name = 'Harvest Travel Hat'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'HEAD' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'straw'
  AND costume.characterMaterialColors = JSON_OBJECT('cloth','straw','metal','reed','secondary','black')
  AND BINARY costume.characterProfile = 'thatch-hat' AND BINARY design.id = 'thatch-hat' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '36f192bbc06ae93cbee2bfaa91cb764d7e2680ae70e502eaf3e7b7c6fbe6d68a'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'icebranch-diadem', 'Icebranch Diadem', 'Pale branching antlers edged with glacial blue.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'HEAD', 'SELF', design.image, design.id, 'rime',
  JSON_OBJECT('cloth','rime','metal','silverice','trim','silverice'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'icebranch-crown' AND BINARY design.id = 'icebranch-crown' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '9a266841d36b803d85ccea637d2f645b818882b42c70a99231a065cbb644474c'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'icebranch-diadem'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId = 'HF7DU5E-Eo3bgxQ-R0pS8' AND BINARY actor.userId = 'HF7DU5E-Eo3bgxQ-R0pS8'
  AND actor.isAi = TRUE AND actor.isSummon = FALSE AND actor.inArena = TRUE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/jP9H2n07VZ7SmKj8-YfcK.webp'
  AND BINARY costume.id = 'icebranch-diadem' AND BINARY costume.name = 'Icebranch Diadem'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'HEAD' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'rime'
  AND costume.characterMaterialColors = JSON_OBJECT('cloth','rime','metal','silverice','trim','silverice')
  AND BINARY costume.characterProfile = 'icebranch-crown' AND BINARY design.id = 'icebranch-crown' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '9a266841d36b803d85ccea637d2f645b818882b42c70a99231a065cbb644474c'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'flowering-halo', 'Flowering Halo', 'A gilded wheel of spokes framed by flowering branches.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'HEAD', 'SELF', design.image, design.id, 'plum',
  JSON_OBJECT('cloth','plum','metal','brass','trim','blush'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'blossom-wheel' AND BINARY design.id = 'blossom-wheel' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'db83a5c6f15ebdec6fc889a81f49c8e9010d0ae165e763c575119feb693401f3'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'flowering-halo'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.isAi = TRUE AND actor.isSummon = FALSE
  AND (
    (actor.userId = 'yyl49IwWOet9jax-5Dv0a' AND BINARY actor.userId = 'yyl49IwWOet9jax-5Dv0a'
      AND actor.inArena = TRUE AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/m-Dl27oHF1rtNlyAm-dv6.webp')
    OR (actor.userId = 'H0x1INArubwEtPMt0YR0e' AND BINARY actor.userId = 'H0x1INArubwEtPMt0YR0e'
      AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/bn0WSLZhQDTiNPWveEtmy.webp'
      AND EXISTS (
        SELECT 1 FROM AiTransformation AS phase
        INNER JOIN UserData AS origin ON origin.userId = phase.userId
        WHERE phase.userId = 'yyl49IwWOet9jax-5Dv0a' AND BINARY phase.userId = 'yyl49IwWOet9jax-5Dv0a'
          AND BINARY origin.userId = BINARY phase.userId AND BINARY phase.nextAiId = BINARY actor.userId
          AND origin.isAi = TRUE AND origin.isSummon = FALSE AND origin.inArena = TRUE
          AND BINARY origin.avatar = 'https://ui0arpl8sm.ufs.sh/f/m-Dl27oHF1rtNlyAm-dv6.webp'
      ))
  )
  AND BINARY costume.id = 'flowering-halo' AND BINARY costume.name = 'Flowering Halo'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'HEAD' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'plum'
  AND costume.characterMaterialColors = JSON_OBJECT('cloth','plum','metal','brass','trim','blush')
  AND BINARY costume.characterProfile = 'blossom-wheel' AND BINARY design.id = 'blossom-wheel' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'db83a5c6f15ebdec6fc889a81f49c8e9010d0ae165e763c575119feb693401f3'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'river-spirit-wrap', 'River Spirit Wrap', 'A deep blue robe with a pale collar and a rippling hem.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'CHEST', 'SELF', design.image, design.id, 'blue',
  JSON_OBJECT('cloth','blue','trim','white','secondary','white','leather','red'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'ceremonial-wrap' AND BINARY design.id = 'ceremonial-wrap' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '1a3e019008f5447512f34e253289962cf49ac6e00227408abbc1fa15b05f593c'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'river-spirit-wrap'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId = '71AN-IjKcA8FrjirWLyDY' AND BINARY actor.userId = '71AN-IjKcA8FrjirWLyDY'
  AND actor.isAi = TRUE AND actor.isSummon = FALSE AND actor.inArena = TRUE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-71AN-IjKcA8FrjirWLyDY-main-e04323156f1a.webp'
  AND BINARY costume.id = 'river-spirit-wrap' AND BINARY costume.name = 'River Spirit Wrap'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'CHEST' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'blue'
  AND costume.characterMaterialColors = JSON_OBJECT('cloth','blue','trim','white','secondary','white','leather','red')
  AND BINARY costume.characterProfile = 'ceremonial-wrap' AND BINARY design.id = 'ceremonial-wrap' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '1a3e019008f5447512f34e253289962cf49ac6e00227408abbc1fa15b05f593c'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'foundry-inspection-canister', 'Foundry Inspection Canister', 'A blue glass canister in a silver frame.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'HAND', 'SELF', design.image, design.id, 'brown',
  JSON_OBJECT('wood','brown','metal','silver','gem','blue','trim','brown'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'inspection-canister' AND BINARY design.id = 'inspection-canister' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '7e673915df27514688589eecd5f9041428ac2f58215f312fe198351f24aaab81'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, 'HAND_1', costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'foundry-inspection-canister'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId IN ('2OXJEXoktxJcjqMkE851g', 'D0QOfen_krYc1l7QgzVvr', 'gd41Je7jTbQXjpHks1x7J', 'V_WvKgkLIux79A8it4Sg8')
  AND BINARY actor.userId IN ('2OXJEXoktxJcjqMkE851g', 'D0QOfen_krYc1l7QgzVvr', 'gd41Je7jTbQXjpHks1x7J', 'V_WvKgkLIux79A8it4Sg8')
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-main-e5ee91c495de.webp'
  AND BINARY costume.id = 'foundry-inspection-canister' AND BINARY costume.name = 'Foundry Inspection Canister'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'HAND' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'brown'
  AND costume.characterMaterialColors = JSON_OBJECT('wood','brown','metal','silver','gem','blue','trim','brown')
  AND BINARY costume.characterProfile = 'inspection-canister' AND BINARY design.id = 'inspection-canister' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '7e673915df27514688589eecd5f9041428ac2f58215f312fe198351f24aaab81'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'foundry-ampoule-case', 'Foundry Ampoule Case', 'A dark metal case with space for two blue ampoules.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'HAND', 'SELF', design.image, design.id, 'brown',
  JSON_OBJECT('wood','brown','metal','gray','gem','blue','trim','black'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'ampoule-toolcase' AND BINARY design.id = 'ampoule-toolcase' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'f229e37a2a9691541c8976181289a054d3494e1990c1b2b23f81e8cef9afbe2e'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, 'HAND_2', costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'foundry-ampoule-case'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId IN ('2OXJEXoktxJcjqMkE851g', 'D0QOfen_krYc1l7QgzVvr', 'gd41Je7jTbQXjpHks1x7J', 'V_WvKgkLIux79A8it4Sg8')
  AND BINARY actor.userId IN ('2OXJEXoktxJcjqMkE851g', 'D0QOfen_krYc1l7QgzVvr', 'gd41Je7jTbQXjpHks1x7J', 'V_WvKgkLIux79A8it4Sg8')
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-main-e5ee91c495de.webp'
  AND BINARY costume.id = 'foundry-ampoule-case' AND BINARY costume.name = 'Foundry Ampoule Case'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'HAND' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'brown'
  AND costume.characterMaterialColors = JSON_OBJECT('wood','brown','metal','gray','gem','blue','trim','black')
  AND BINARY costume.characterProfile = 'ampoule-toolcase' AND BINARY design.id = 'ampoule-toolcase' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'f229e37a2a9691541c8976181289a054d3494e1990c1b2b23f81e8cef9afbe2e'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('peach-spirit', 'Peach spirit', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWuM7mtvszvj71yaSYC0MDOmbko5q9JAGuLHf', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtlEKNnUYJDfpFXWm3nrcPluEtIZqyLkaSV1j","sha256":"7dd56672bafbf2d75621c56bee92ecb5f9f5b8f857036f0c3aed8056257a7e71","bytes":1634,"category":"headgear","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'peach-spirit-mask', 'Peach Spirit Mask', 'A pink spirit mask with garnet horns, flower ornaments and long tassels.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'HEAD', 'SELF', design.image, design.id, 'plum',
  JSON_OBJECT('cloth','plum','metal','gilt','secondary','sakura','trim','rose'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'peach-spirit' AND BINARY design.id = 'peach-spirit' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '7dd56672bafbf2d75621c56bee92ecb5f9f5b8f857036f0c3aed8056257a7e71'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'peach-spirit-mask'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId = 'kkRImVBXHpsbT5umRzTEo' AND BINARY actor.userId = 'kkRImVBXHpsbT5umRzTEo'
  AND actor.isAi = TRUE AND actor.isSummon = TRUE
  AND EXISTS (
    SELECT 1 FROM Jutsu AS technique
    WHERE technique.hidden = FALSE
      AND JSON_CONTAINS(technique.effects, JSON_OBJECT('type', 'summon', 'aiId', actor.userId))
  )
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-kkRImVBXHpsbT5umRzTEo-main-e1ecfa3b3e99.webp'
  AND BINARY costume.id = 'peach-spirit-mask' AND BINARY costume.name = 'Peach Spirit Mask'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'HEAD' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'plum'
  AND costume.characterMaterialColors = JSON_OBJECT('cloth','plum','metal','gilt','secondary','sakura','trim','rose')
  AND BINARY costume.characterProfile = 'peach-spirit' AND BINARY design.id = 'peach-spirit' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '7dd56672bafbf2d75621c56bee92ecb5f9f5b8f857036f0c3aed8056257a7e71'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'blossom-travel-kimono', 'Blossom Travel Kimono', 'An ivory travel kimono with crimson cuffs and edging.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'CHEST', 'SELF', design.image, design.id, 'red',
  JSON_OBJECT('cloth','white','secondary','red','trim','red'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'open-travel-kimono' AND BINARY design.id = 'open-travel-kimono' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'cca8b162f066167cb0706fb861214f0c3d5c2fcd345deac047c3df78d3a74ad6'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'blossom-travel-kimono'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId = 'kkRImVBXHpsbT5umRzTEo' AND BINARY actor.userId = 'kkRImVBXHpsbT5umRzTEo'
  AND actor.isAi = TRUE AND actor.isSummon = TRUE
  AND EXISTS (
    SELECT 1 FROM Jutsu AS technique
    WHERE technique.hidden = FALSE
      AND JSON_CONTAINS(technique.effects, JSON_OBJECT('type', 'summon', 'aiId', actor.userId))
  )
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-kkRImVBXHpsbT5umRzTEo-main-e1ecfa3b3e99.webp'
  AND BINARY costume.id = 'blossom-travel-kimono' AND BINARY costume.name = 'Blossom Travel Kimono'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'CHEST' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'red'
  AND costume.characterMaterialColors = JSON_OBJECT('cloth','white','secondary','red','trim','red')
  AND BINARY costume.characterProfile = 'open-travel-kimono' AND BINARY design.id = 'open-travel-kimono' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'cca8b162f066167cb0706fb861214f0c3d5c2fcd345deac047c3df78d3a74ad6'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'T2suAUBwdOOCp3Yr6AaSV'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId = 'kkRImVBXHpsbT5umRzTEo' AND BINARY actor.userId = 'kkRImVBXHpsbT5umRzTEo'
  AND actor.isAi = TRUE AND actor.isSummon = TRUE
  AND EXISTS (
    SELECT 1 FROM Jutsu AS technique
    WHERE technique.hidden = FALSE
      AND JSON_CONTAINS(technique.effects, JSON_OBJECT('type', 'summon', 'aiId', actor.userId))
  )
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-kkRImVBXHpsbT5umRzTEo-main-e1ecfa3b3e99.webp'
  AND BINARY costume.id = 'T2suAUBwdOOCp3Yr6AaSV' AND BINARY costume.name = 'Sash of the Crimson Court'
  AND costume.itemType = 'ARMOR' AND costume.slot = 'WAIST' AND costume.hidden = FALSE
  AND costume.characterColor = 'red' AND costume.characterMaterialColors IS NULL
  AND BINARY costume.characterProfile = 'sash' AND BINARY design.id = 'sash' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '268b9eb523fd6c3f613b5ef11d6671f15da090132bf8848adf84a4d5c21626c1'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('thread-doll-mask', 'Thread doll mask', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmDPZfgHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOGuHObVHevxIThUauQkGJEBY3D2cPqy8f5sp","sha256":"95ad13ea8fafa5a354028b923ba766a63add9acbc900ddb420b8b0553e767cf2","bytes":1675,"category":"headgear","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('thread-streamers', 'Thread streamers', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzul0yXbemvaQu94EYJs8HpxVzofny6iPtbgC', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgmoGwZcU9cpECTimBdjaqbNn7vQsxGR1wLk4","sha256":"170853cb4a1edd6e2d025500e6af11ac69f7dc68a904fda5b62d1443865eb41f","bytes":1572,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'thread-doll-mask', 'Thread Doll Mask', 'A painted doll face framed by dark locks and a stitched smile.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'HEAD', 'SELF', design.image, design.id, 'umber',
  JSON_OBJECT('cloth','umber','metal','ink','trim','wine','secondary','chestnut'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'thread-doll-mask' AND BINARY design.id = 'thread-doll-mask' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '95ad13ea8fafa5a354028b923ba766a63add9acbc900ddb420b8b0553e767cf2'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'thread-streamers', 'Thread Streamers', 'Four folded silk ribbons with curling ends.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'WAIST', 'SELF', design.image, design.id, 'rose',
  JSON_OBJECT('cloth','rose','secondary','wine'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'thread-streamers' AND BINARY design.id = 'thread-streamers' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '170853cb4a1edd6e2d025500e6af11ac69f7dc68a904fda5b62d1443865eb41f'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO ItemVariant (id, itemId, name, image, costType, cost, characterColor, characterMaterialColors)
SELECT 'thread-kimono', costume.id, 'Crimson Thread', costume.image, 'MONEY', 0, 'red', JSON_OBJECT('cloth','red','secondary','black','trim','red')
FROM Item AS costume
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE costume.id = 'blossom-travel-kimono'
  AND BINARY costume.id = 'blossom-travel-kimono' AND BINARY costume.name = 'Blossom Travel Kimono'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'CHEST' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'red'
  AND costume.characterMaterialColors = JSON_OBJECT('cloth','white','secondary','red','trim','red')
  AND BINARY costume.characterProfile = 'open-travel-kimono' AND BINARY design.id = 'open-travel-kimono' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'cca8b162f066167cb0706fb861214f0c3d5c2fcd345deac047c3df78d3a74ad6'
ON DUPLICATE KEY UPDATE id = ItemVariant.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId, variantId)
SELECT actor.userId, costume.slot, costume.id, dye.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id IN ('thread-doll-mask', 'thread-streamers', 'blossom-travel-kimono')
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
LEFT JOIN ItemVariant AS dye ON dye.id = 'thread-kimono' AND BINARY dye.id = 'thread-kimono'
  AND BINARY dye.itemId = BINARY costume.id AND dye.characterProfile IS NULL
  AND BINARY dye.name = 'Crimson Thread' AND dye.costType = 'MONEY' AND dye.cost = 0 AND dye.requiredItemId IS NULL
  AND dye.characterColor = 'red' AND dye.characterMaterialColors = JSON_OBJECT('cloth','red','secondary','black','trim','red')
WHERE actor.userId = 'x8WbnaeJe4fkH-vCi4itG' AND BINARY actor.userId = 'x8WbnaeJe4fkH-vCi4itG'
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-x8WbnaeJe4fkH-vCi4itG-main-e58bfa93e1e4.webp'
  AND EXISTS (
    SELECT 1 FROM Quest AS hunt
    WHERE hunt.hidden = FALSE
      AND JSON_CONTAINS(JSON_EXTRACT(hunt.content, '$.objectives[*].attackers[*].ids[*]'), JSON_QUOTE(actor.userId))
  )
  AND (costume.slot <> 'CHEST' OR dye.id IS NOT NULL)
  AND (
    (costume.id = 'thread-doll-mask'
      AND BINARY costume.id = 'thread-doll-mask' AND BINARY costume.name = 'Thread Doll Mask'
      AND costume.itemType = 'COSMETIC' AND costume.slot = 'HEAD' AND costume.inShop = FALSE AND costume.hidden = FALSE
      AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
      AND costume.characterColor = 'umber'
      AND costume.characterMaterialColors = JSON_OBJECT('cloth','umber','metal','ink','trim','wine','secondary','chestnut')
      AND BINARY costume.characterProfile = 'thread-doll-mask' AND BINARY design.id = 'thread-doll-mask' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '95ad13ea8fafa5a354028b923ba766a63add9acbc900ddb420b8b0553e767cf2')
    OR (costume.id = 'thread-streamers'
      AND BINARY costume.id = 'thread-streamers' AND BINARY costume.name = 'Thread Streamers'
      AND costume.itemType = 'COSMETIC' AND costume.slot = 'WAIST' AND costume.inShop = FALSE AND costume.hidden = FALSE
      AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
      AND costume.characterColor = 'rose'
      AND costume.characterMaterialColors = JSON_OBJECT('cloth','rose','secondary','wine')
      AND BINARY costume.characterProfile = 'thread-streamers' AND BINARY design.id = 'thread-streamers' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '170853cb4a1edd6e2d025500e6af11ac69f7dc68a904fda5b62d1443865eb41f')
    OR (costume.id = 'blossom-travel-kimono'
      AND BINARY costume.id = 'blossom-travel-kimono' AND BINARY costume.name = 'Blossom Travel Kimono'
      AND costume.itemType = 'COSMETIC' AND costume.slot = 'CHEST' AND costume.inShop = FALSE AND costume.hidden = FALSE
      AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
      AND costume.characterColor = 'red'
      AND costume.characterMaterialColors = JSON_OBJECT('cloth','white','secondary','red','trim','red')
      AND BINARY costume.characterProfile = 'open-travel-kimono' AND BINARY design.id = 'open-travel-kimono' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'cca8b162f066167cb0706fb861214f0c3d5c2fcd345deac047c3df78d3a74ad6')
  )
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('daybreak-crown', 'Daybreak crown', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSkCjJUV3jWrEB7TyZlmpoAxMK5Qi16kNPVJu', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYmp8EtOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d","sha256":"a54e43d110904a3505b7ad1a02c70b17c3df54ee5abd2771cf1e7937d945bafa","bytes":1696,"category":"headgear","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO GameAsset (id, name, type, image, url, hidden, licenseDetails, characterConfig, characterManifest)
VALUES ('daybreak-train', 'Daybreak train', 'CHARACTER', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJedz4C6yV3OvUJQExAi0bGoIZDF74LqSnHRdp', '', FALSE, '', NULL, '{"url":"https://uploadthing.b-cdn.net/f/Hzww9EQvYURJX8KXT0qIOpAoLKbZ4nW9Rsil2V67yuFwQhqv","sha256":"24c43a135c3ebf2b64cf8b1c6f7316852dee696c45d4f52436962cf4e249c3b3","bytes":1598,"category":"equipment","format":"model"}')
ON DUPLICATE KEY UPDATE id=GameAsset.id;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'daybreak-crown', 'Daybreak Crown', 'A ring of sun rays above dark flowing hair.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'HEAD', 'SELF', design.image, design.id, 'umber',
  JSON_OBJECT('cloth','umber','metal','gilt','trim','rose','secondary','chestnut'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'daybreak-crown' AND BINARY design.id = 'daybreak-crown' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'a54e43d110904a3505b7ad1a02c70b17c3df54ee5abd2771cf1e7937d945bafa'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'daybreak-train', 'Daybreak Train', 'A jeweled belt with a fan of ivory and gold plumes.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'WAIST', 'SELF', design.image, design.id, 'pearl',
  JSON_OBJECT('cloth','pearl','secondary','cream','metal','gilt','trim','rose'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'daybreak-train' AND BINARY design.id = 'daybreak-train' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '24c43a135c3ebf2b64cf8b1c6f7316852dee696c45d4f52436962cf4e249c3b3'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'daybreak-skirt', 'Daybreak Skirt', 'Ivory folds edged with red and gold.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'LEGS', 'SELF', design.image, design.id, 'white',
  JSON_OBJECT('cloth','white','secondary','red','leather','gold'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'skirt' AND BINARY design.id = 'skirt' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '5289aa29f200b54df2e4dce4ccae4c3d52274550d5d5e33c888e4814b3a2b793'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id IN ('daybreak-crown', 'daybreak-train', 'blossom-travel-kimono', 'daybreak-skirt')
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId = '2ynvJXB7NSFaa-Ygyuy_c' AND BINARY actor.userId = '2ynvJXB7NSFaa-Ygyuy_c'
  AND actor.isAi = TRUE AND actor.isSummon = FALSE AND actor.inArena = TRUE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2ynvJXB7NSFaa-Ygyuy_c-main-3905dd4ba72b.webp'
  AND (
    (BINARY costume.id = 'daybreak-crown' AND BINARY costume.name = 'Daybreak Crown'
      AND costume.itemType = 'COSMETIC' AND costume.slot = 'HEAD' AND costume.inShop = FALSE AND costume.hidden = FALSE
      AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
      AND costume.characterColor = 'umber'
      AND costume.characterMaterialColors = JSON_OBJECT('cloth','umber','metal','gilt','trim','rose','secondary','chestnut')
      AND BINARY costume.characterProfile = 'daybreak-crown' AND BINARY design.id = 'daybreak-crown' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'a54e43d110904a3505b7ad1a02c70b17c3df54ee5abd2771cf1e7937d945bafa')
    OR (BINARY costume.id = 'daybreak-train' AND BINARY costume.name = 'Daybreak Train'
      AND costume.itemType = 'COSMETIC' AND costume.slot = 'WAIST' AND costume.inShop = FALSE AND costume.hidden = FALSE
      AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
      AND costume.characterColor = 'pearl'
      AND costume.characterMaterialColors = JSON_OBJECT('cloth','pearl','secondary','cream','metal','gilt','trim','rose')
      AND BINARY costume.characterProfile = 'daybreak-train' AND BINARY design.id = 'daybreak-train' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '24c43a135c3ebf2b64cf8b1c6f7316852dee696c45d4f52436962cf4e249c3b3')
    OR (BINARY costume.id = 'daybreak-skirt' AND BINARY costume.name = 'Daybreak Skirt'
      AND costume.itemType = 'COSMETIC' AND costume.slot = 'LEGS' AND costume.inShop = FALSE AND costume.hidden = FALSE
      AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
      AND costume.characterColor = 'white'
      AND costume.characterMaterialColors = JSON_OBJECT('cloth','white','secondary','red','leather','gold')
      AND BINARY costume.characterProfile = 'skirt' AND BINARY design.id = 'skirt' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '5289aa29f200b54df2e4dce4ccae4c3d52274550d5d5e33c888e4814b3a2b793')
    OR (BINARY costume.id = 'blossom-travel-kimono' AND BINARY costume.name = 'Blossom Travel Kimono'
      AND costume.itemType = 'COSMETIC' AND costume.slot = 'CHEST' AND costume.inShop = FALSE AND costume.hidden = FALSE
      AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
      AND costume.characterColor = 'red'
      AND costume.characterMaterialColors = JSON_OBJECT('cloth','white','secondary','red','trim','red')
      AND BINARY costume.characterProfile = 'open-travel-kimono' AND BINARY design.id = 'open-travel-kimono' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'cca8b162f066167cb0706fb861214f0c3d5c2fcd345deac047c3df78d3a74ad6')
  )
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

-- The shipwright shares the default portrait. Only its published quest and exact template identify it.
INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id IN ('foundry-work-apron', 'deck-warden-trousers', 'deck-warden-boots')
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId = '6_c1fpF8YXIjoaLX0mIRT' AND BINARY actor.userId = '6_c1fpF8YXIjoaLX0mIRT'
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND BINARY actor.avatar = 'https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp' AND BINARY actor.avatarLight = BINARY actor.avatar
  AND EXISTS (
    SELECT 1 FROM Quest AS cradle
    WHERE cradle.id = 'pCFFWT8ZNDMfXCrvR-0hk' AND BINARY cradle.id = 'pCFFWT8ZNDMfXCrvR-0hk'
      AND cradle.hidden = FALSE
      AND JSON_CONTAINS(JSON_EXTRACT(cradle.content, '$.objectives[*].opponentAIs[*].ids[*]'), JSON_QUOTE(actor.userId))
  )
  AND costume.itemType = 'COSMETIC' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND (
    (BINARY costume.id = 'foundry-work-apron' AND BINARY costume.name = 'Foundry Work Apron' AND costume.slot = 'CHEST'
      AND costume.characterColor = 'black' AND costume.characterMaterialColors = JSON_OBJECT('cloth','black','gem','brown','leather','brown','secondary','black','trim','silver')
      AND BINARY costume.characterProfile = 'leather-work-apron' AND BINARY design.id = 'leather-work-apron' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '5d3d1d208cb01e0f11f1587d8d80807d34bb98dceb723f04c8f42e933d612b8e')
    OR (BINARY costume.id = 'deck-warden-trousers' AND BINARY costume.name = 'Deck Warden Trousers' AND costume.slot = 'LEGS'
      AND costume.characterColor = 'black' AND costume.characterMaterialColors = JSON_OBJECT('cloth','black','secondary','black','leather','black','metal','brown')
      AND BINARY costume.characterProfile = 'panelled-field-trousers' AND BINARY design.id = 'panelled-field-trousers' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '1ca54c882dc2ae9235588254b2486582aa08349d3c947852aa27446e0019b36a')
    OR (BINARY costume.id = 'deck-warden-boots' AND BINARY costume.name = 'Deck Warden Boots' AND costume.slot = 'FEET'
      AND costume.characterColor = 'black' AND costume.characterMaterialColors = JSON_OBJECT('cloth','black','leather','black')
      AND BINARY costume.characterProfile = 'shoes-9c8907d1e0' AND BINARY design.id = 'shoes-9c8907d1e0' AND design.type = 'CHARACTER' AND design.hidden = FALSE
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = '0417c6711ca95286facc5da6bf83b10d36e0b45173c927212c00f64fbc239eaa')
  )
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

-- The two ship crews share the travel coat. Their hood and the sentinel cuirass reuse fitted dyes.
INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT fit.itemKey, fit.itemName, fit.description, JSON_ARRAY(), 'COSMETIC', 'COMMON', fit.positionName, 'SELF',
  design.image, design.id, fit.baseColor, fit.basePalette, FALSE, TRUE, FALSE
FROM JSON_TABLE('[
  ["wayfinder-coat","Wayfinder Coat","CHEST","tidebound-travel-coat","ed811a01e356a661aef2f1fa13aaff40a7448deee031cc1ebbb513276090a4fc","tide-ink",{"cloth":"tide-ink","secondary":"tide-leather","trim":"tide-leather","gem":"tide-azure","leather":"tide-ink"},"A dark travel coat with leather edging and an azure clasp."],
  ["skyglass-sash","Skyglass Sash","WAIST","ragged-guard-sash","32a59ae4ab30694c003ce6998ba044bfea26c0cdf823247e4b0acf0d0886cbd6","guard-blue",{"cloth":"guard-blue","secondary":"guard-blue","trim":"guard-blue","metal":"guard-steel","wood":"guard-bronze","leather":"guard-binding"},"A frayed blue sash with bronze fittings."],
  ["skyglass-boots","Skyglass Boots","FEET","shoes-253094259c","8504ad3be4f8605e2827bc17049f3e8e68af17ca308fbb84f6c04560866c7e6f","guard-blue",{"cloth":"guard-steel","secondary":"guard-steel","metal":"guard-steel","trim":"guard-bronze","leather":"guard-steel"},"Steel boots edged with bronze."]
]', '$[*]' COLUMNS (
  itemKey VARCHAR(48) PATH '$[0]',
  itemName VARCHAR(80) PATH '$[1]',
  positionName VARCHAR(12) PATH '$[2]',
  profileId VARCHAR(64) PATH '$[3]',
  digest CHAR(64) PATH '$[4]',
  baseColor VARCHAR(32) PATH '$[5]',
  basePalette JSON PATH '$[6]',
  description VARCHAR(180) PATH '$[7]'
)) AS fit
INNER JOIN GameAsset AS design ON design.id = BINARY fit.profileId
  AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = BINARY fit.digest
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO ItemVariant (id, itemId, name, image, costType, cost, characterColor, characterMaterialColors, `order`)
SELECT fit.dyeId, garment.id, fit.dyeName, garment.image, 'MONEY', 0, fit.dyeColor, fit.palette,
  IF(fit.dyeId = 'skyglass-hood', 2, 1)
FROM JSON_TABLE('[
  ["deck-warden-hood","Deck Warden Hood","HEAD","rounded-hood","41948f4eca30a1cf673075fa72ea16810b1411af648efde3fbf7e41535c0761b","black",{"cloth":"black","secondary":"blue","trim":"blue"},0,"wayfinder-hood","Wayfinder","tide-ink",{"cloth":"tide-ink","trim":"tide-leather","secondary":"tide-ink"}],
  ["deck-warden-hood","Deck Warden Hood","HEAD","rounded-hood","41948f4eca30a1cf673075fa72ea16810b1411af648efde3fbf7e41535c0761b","black",{"cloth":"black","secondary":"blue","trim":"blue"},1,"skyglass-hood","Skyglass","guard-blue",{"cloth":"guard-blue","secondary":"guard-blue","leather":"guard-binding","metal":"guard-steel","trim":"guard-bronze","gem":"guard-steel"}],
  ["sunlit-cuirass","Sunlit Cuirass","CHEST","lapped-guard-cuirass","050cdb61014da794e938d0616fecce47aa8950c84f457e1fb36fbebe4f693a57","gold",{"cloth":"blue","metal":"gold","secondary":"blue","leather":"brown","trim":"brown","gem":"blue"},1,"skyglass-cuirass","Skyglass","guard-steel",{"cloth":"guard-blue","secondary":"guard-blue","metal":"guard-steel","trim":"guard-bronze","leather":"guard-binding","gem":"guard-steel"}]
]', '$[*]' COLUMNS (
  itemKey VARCHAR(48) PATH '$[0]',
  itemName VARCHAR(80) PATH '$[1]',
  positionName VARCHAR(12) PATH '$[2]',
  profileId VARCHAR(64) PATH '$[3]',
  digest CHAR(64) PATH '$[4]',
  baseColor VARCHAR(32) PATH '$[5]',
  basePalette JSON PATH '$[6]',
  outfitId INT PATH '$[7]',
  dyeId VARCHAR(48) PATH '$[8]',
  dyeName VARCHAR(80) PATH '$[9]',
  dyeColor VARCHAR(32) PATH '$[10]',
  palette JSON PATH '$[11]'
)) AS fit
INNER JOIN Item AS garment ON garment.id = BINARY fit.itemKey
  AND BINARY garment.name = BINARY fit.itemName AND garment.slot = BINARY fit.positionName
  AND garment.itemType = 'COSMETIC' AND garment.inShop = FALSE AND garment.hidden = FALSE
  AND garment.preventBattleUsage = TRUE AND garment.canBeTraded = FALSE AND garment.effects = JSON_ARRAY()
  AND BINARY garment.characterProfile = BINARY fit.profileId AND BINARY garment.characterColor = BINARY fit.baseColor
  AND garment.characterMaterialColors = fit.basePalette
INNER JOIN GameAsset AS design ON design.id = BINARY fit.profileId
  AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = BINARY fit.digest
ON DUPLICATE KEY UPDATE id = ItemVariant.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId, variantId)
SELECT actor.userId, garment.slot, garment.id, dye.id
FROM JSON_TABLE('[
  ["kW67ukAMLxHk-_geH7OVN","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-v7T9_XdGMfP46em0dPuBc-main-84598d9f5e8a.webp",0],
  ["LpEyF6qdbZA7yaznAXz6_","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-v7T9_XdGMfP46em0dPuBc-main-84598d9f5e8a.webp",0],
  ["rXGmJtLdQM1ufK0j6MKhL","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-v7T9_XdGMfP46em0dPuBc-main-84598d9f5e8a.webp",0],
  ["v7T9_XdGMfP46em0dPuBc","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-v7T9_XdGMfP46em0dPuBc-main-84598d9f5e8a.webp",0],
  ["y3z0Y3NTb9VS0VLWSj9Ox","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-0PZU_FvlbM3ErYGlD5r56-main-e3de85db0334.webp",0],
  ["0PZU_FvlbM3ErYGlD5r56","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-0PZU_FvlbM3ErYGlD5r56-main-e3de85db0334.webp",0],
  ["fslOtR2l_ndK1F5oFQH1D","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-0PZU_FvlbM3ErYGlD5r56-main-e3de85db0334.webp",0],
  ["TjKuLv6msiQ2iMyGYz0ks","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-0PZU_FvlbM3ErYGlD5r56-main-e3de85db0334.webp",0],
  ["3lqAf9rhGsYLuzraoCstv","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-main-782112d1afca.webp",1],
  ["3V_gdHYaclMB1gTyOPAbV","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-main-782112d1afca.webp",1],
  ["eIAwMQw7RPLVLUKW41FGX","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-main-782112d1afca.webp",1],
  ["F2O9Oh8E19aHCzbvg-5jy","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-main-782112d1afca.webp",1],
  ["KsQdeJQVn_mmxrcv3pOPt","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-main-782112d1afca.webp",1],
  ["TIHlWmLY6-_bykVShjoM2","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-main-782112d1afca.webp",1],
  ["tlxAcWBA4ILkO4o6afZd9","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-main-782112d1afca.webp",1],
  ["VRGsNo27XA5pJwpz71xQI","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-main-782112d1afca.webp",1]
]', '$[*]' COLUMNS (
  actorId VARCHAR(32) PATH '$[0]',
  portrait VARCHAR(255) PATH '$[1]',
  outfitId INT PATH '$[2]'
)) AS crew
INNER JOIN UserData AS actor ON actor.userId = BINARY crew.actorId
  AND actor.isAi = TRUE AND actor.isSummon = FALSE AND BINARY actor.avatar = BINARY crew.portrait
INNER JOIN JSON_TABLE('[
  ["wayfinder-coat","Wayfinder Coat","CHEST","tidebound-travel-coat","ed811a01e356a661aef2f1fa13aaff40a7448deee031cc1ebbb513276090a4fc","tide-ink",{"cloth":"tide-ink","secondary":"tide-leather","trim":"tide-leather","gem":"tide-azure","leather":"tide-ink"},0,null,null,null,null],
  ["skyglass-sash","Skyglass Sash","WAIST","ragged-guard-sash","32a59ae4ab30694c003ce6998ba044bfea26c0cdf823247e4b0acf0d0886cbd6","guard-blue",{"cloth":"guard-blue","secondary":"guard-blue","trim":"guard-blue","metal":"guard-steel","wood":"guard-bronze","leather":"guard-binding"},1,null,null,null,null],
  ["skyglass-boots","Skyglass Boots","FEET","shoes-253094259c","8504ad3be4f8605e2827bc17049f3e8e68af17ca308fbb84f6c04560866c7e6f","guard-blue",{"cloth":"guard-steel","secondary":"guard-steel","metal":"guard-steel","trim":"guard-bronze","leather":"guard-steel"},1,null,null,null,null],
  ["deck-warden-hood","Deck Warden Hood","HEAD","rounded-hood","41948f4eca30a1cf673075fa72ea16810b1411af648efde3fbf7e41535c0761b","black",{"cloth":"black","secondary":"blue","trim":"blue"},0,"wayfinder-hood","Wayfinder","tide-ink",{"cloth":"tide-ink","trim":"tide-leather","secondary":"tide-ink"}],
  ["deck-warden-hood","Deck Warden Hood","HEAD","rounded-hood","41948f4eca30a1cf673075fa72ea16810b1411af648efde3fbf7e41535c0761b","black",{"cloth":"black","secondary":"blue","trim":"blue"},1,"skyglass-hood","Skyglass","guard-blue",{"cloth":"guard-blue","secondary":"guard-blue","leather":"guard-binding","metal":"guard-steel","trim":"guard-bronze","gem":"guard-steel"}],
  ["sunlit-cuirass","Sunlit Cuirass","CHEST","lapped-guard-cuirass","050cdb61014da794e938d0616fecce47aa8950c84f457e1fb36fbebe4f693a57","gold",{"cloth":"blue","metal":"gold","secondary":"blue","leather":"brown","trim":"brown","gem":"blue"},1,"skyglass-cuirass","Skyglass","guard-steel",{"cloth":"guard-blue","secondary":"guard-blue","metal":"guard-steel","trim":"guard-bronze","leather":"guard-binding","gem":"guard-steel"}]
]', '$[*]' COLUMNS (
  itemKey VARCHAR(48) PATH '$[0]',
  itemName VARCHAR(80) PATH '$[1]',
  positionName VARCHAR(12) PATH '$[2]',
  profileId VARCHAR(64) PATH '$[3]',
  digest CHAR(64) PATH '$[4]',
  baseColor VARCHAR(32) PATH '$[5]',
  basePalette JSON PATH '$[6]',
  outfitId INT PATH '$[7]',
  dyeId VARCHAR(48) PATH '$[8]',
  dyeName VARCHAR(80) PATH '$[9]',
  dyeColor VARCHAR(32) PATH '$[10]',
  palette JSON PATH '$[11]'
)) AS fit ON fit.outfitId = crew.outfitId
INNER JOIN Item AS garment ON garment.id = BINARY fit.itemKey
  AND BINARY garment.name = BINARY fit.itemName AND garment.slot = BINARY fit.positionName
  AND garment.itemType = 'COSMETIC' AND garment.inShop = FALSE AND garment.hidden = FALSE
  AND garment.preventBattleUsage = TRUE AND garment.canBeTraded = FALSE AND garment.effects = JSON_ARRAY()
  AND BINARY garment.characterProfile = BINARY fit.profileId AND BINARY garment.characterColor = BINARY fit.baseColor
  AND garment.characterMaterialColors = fit.basePalette
INNER JOIN GameAsset AS design ON design.id = BINARY fit.profileId
  AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = BINARY fit.digest
LEFT JOIN ItemVariant AS dye ON dye.id = BINARY fit.dyeId
  AND BINARY dye.itemId = BINARY garment.id AND dye.characterProfile IS NULL
  AND BINARY dye.name = BINARY fit.dyeName AND dye.costType = 'MONEY' AND dye.cost = 0 AND dye.requiredItemId IS NULL
  AND BINARY dye.characterColor = BINARY fit.dyeColor AND dye.characterMaterialColors = fit.palette
WHERE (fit.dyeId IS NULL OR dye.id IS NOT NULL)
  AND EXISTS (
    SELECT 1 FROM Quest AS voyage
    WHERE voyage.hidden = FALSE
      AND JSON_CONTAINS(JSON_EXTRACT(voyage.content, '$.objectives[*].opponentAIs[*].ids[*]'), JSON_QUOTE(actor.userId))
  )
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT 'ash-travel-kimono', 'Ash Travel Kimono', 'A charcoal wrap with a gray sash and weathered sleeves.',
  JSON_ARRAY(), 'COSMETIC', 'COMMON', 'CHEST', 'SELF', design.image, design.id, 'black',
  JSON_OBJECT('cloth','black','secondary','gray','trim','black'), FALSE, TRUE, FALSE
FROM GameAsset AS design
WHERE design.id = 'open-travel-kimono' AND BINARY design.id = 'open-travel-kimono' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'cca8b162f066167cb0706fb861214f0c3d5c2fcd345deac047c3df78d3a74ad6'
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId)
SELECT actor.userId, costume.slot, costume.id
FROM UserData AS actor
INNER JOIN Item AS costume ON costume.id = 'ash-travel-kimono'
INNER JOIN GameAsset AS design ON design.id = costume.characterProfile
WHERE actor.userId = 'g8l7lt-ua1ptrWvhqjrnl' AND BINARY actor.userId = 'g8l7lt-ua1ptrWvhqjrnl'
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND BINARY actor.avatar = 'https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-g8l7lt-ua1ptrWvhqjrnl-main-7118349e6c67.webp'
  AND EXISTS (
    SELECT 1 FROM Quest AS encounter
    WHERE encounter.hidden = FALSE
      AND JSON_CONTAINS(JSON_EXTRACT(encounter.content, '$.objectives[*].opponentAIs[*].ids[*]'), JSON_QUOTE(actor.userId))
  )
  AND BINARY costume.id = 'ash-travel-kimono' AND BINARY costume.name = 'Ash Travel Kimono'
  AND costume.itemType = 'COSMETIC' AND costume.slot = 'CHEST' AND costume.inShop = FALSE AND costume.hidden = FALSE
  AND costume.preventBattleUsage = TRUE AND costume.canBeTraded = FALSE AND costume.effects = JSON_ARRAY()
  AND costume.characterColor = 'black'
  AND costume.characterMaterialColors = JSON_OBJECT('cloth','black','secondary','gray','trim','black')
  AND BINARY costume.characterProfile = 'open-travel-kimono' AND BINARY design.id = 'open-travel-kimono' AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = 'cca8b162f066167cb0706fb861214f0c3d5c2fcd345deac047c3df78d3a74ad6'
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

-- Trial forms share cosmetics and select dyes by portrait.
INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT fit.itemKey, fit.itemName, fit.description, JSON_ARRAY(), 'COSMETIC', 'COMMON', fit.positionName, 'SELF',
  design.image, design.id, fit.baseColor, fit.basePalette, FALSE, TRUE, FALSE
FROM JSON_TABLE('[
  ["indigo-tie","Indigo Head Tie","HEAD","headband-tied","1b7748e9daeaabc804e12a59cc615e912b6ac060893646f11bb27330d65b3d60","blue",{"cloth":"blue","secondary":"black"},"A dark headband with a pale metal plate and trailing ties."],
  ["indigo-field-wrap","Indigo Field Wrap","CHEST","field-wrap-top","2846e9028f401a24ac241d2fb081b654b0465a747e20508118df1b1788a7be97","blue",{"cloth":"blue","trim":"white","secondary":"black","leather":"black","gem":"black"},"An open indigo jacket with light rolled cuffs."],
  ["indigo-sandals","Indigo Sandals","FEET","open-toe-training-sandals","bb791b894edacc1f074b8e0e31a8c9158ceb9913e84ecb67992978bf34c71a10","blue",{"cloth":"blue","leather":"black"},"Indigo sandals over dark leather soles."],
  ["pulse-plate","Pulse Plate","CHEST","plate","65a49e937fe588f563891aa9b95b62b89308925098a3f204cb3c7fe619fdc118","silver",{"metal":"silver","cloth":"black","gem":"blue","leather":"black","trim":"blue"},"Silver chest panels with a cyan crystal and articulated sleeves."],
  ["pulse-boots","Pulse Boots","FEET","footarmour","3673ba339e8865945c024f4c4e9a0f672988e9db5f562505cdb79ed81e1ceb8b","silver",{"metal":"silver","trim":"blue"},"Silver boots with bright blue inlays and dark soles."],
  ["indigo-trial-scarf","Indigo Trial Scarf","ITEM","long-field-scarf","43a1cfeedd881353c523c4e8a0263aa3b11fbf660ab8779d1b42faac598cc520","blue",{"cloth":"blue","trim":"black"},"A long indigo scarf with a double tail."]
]', '$[*]' COLUMNS (
  itemKey VARCHAR(48) PATH '$[0]',
  itemName VARCHAR(80) PATH '$[1]',
  positionName VARCHAR(12) PATH '$[2]',
  profileId VARCHAR(64) PATH '$[3]',
  digest CHAR(64) PATH '$[4]',
  baseColor VARCHAR(32) PATH '$[5]',
  basePalette JSON PATH '$[6]',
  description VARCHAR(180) PATH '$[7]'
)) AS fit
INNER JOIN GameAsset AS design ON design.id = BINARY fit.profileId
  AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = BINARY fit.digest
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO ItemVariant (id, itemId, name, image, costType, cost, characterColor, characterMaterialColors, `order`)
SELECT fit.dyeId, garment.id, fit.dyeName, garment.image, 'MONEY', 0, fit.dyeColor, fit.palette, 3
FROM JSON_TABLE('[
  ["deck-warden-trousers","Deck Warden Trousers","LEGS","panelled-field-trousers","1ca54c882dc2ae9235588254b2486582aa08349d3c947852aa27446e0019b36a","black",{"cloth":"black","secondary":"black","leather":"black","metal":"brown"},"silver-joints","Silver Joints","gray",{"cloth":"gray","metal":"silver","secondary":"black","leather":"black"}],
  ["indigo-tie","Indigo Head Tie","HEAD","headband-tied","1b7748e9daeaabc804e12a59cc615e912b6ac060893646f11bb27330d65b3d60","blue",{"cloth":"blue","secondary":"black"},"amethyst-tie","Amethyst","purple",{"cloth":"purple","secondary":"black"}],
  ["pulse-plate","Pulse Plate","CHEST","plate","65a49e937fe588f563891aa9b95b62b89308925098a3f204cb3c7fe619fdc118","silver",{"metal":"silver","cloth":"black","gem":"blue","leather":"black","trim":"blue"},"amethyst-plate","Amethyst","black",{"metal":"black","cloth":"black","trim":"purple","leather":"black","gem":"purple"}],
  ["pulse-boots","Pulse Boots","FEET","footarmour","3673ba339e8865945c024f4c4e9a0f672988e9db5f562505cdb79ed81e1ceb8b","silver",{"metal":"silver","trim":"blue"},"amethyst-boots","Amethyst","black",{"metal":"black","trim":"purple"}],
  ["skyglass-sash","Skyglass Sash","WAIST","ragged-guard-sash","32a59ae4ab30694c003ce6998ba044bfea26c0cdf823247e4b0acf0d0886cbd6","guard-blue",{"cloth":"guard-blue","secondary":"guard-blue","trim":"guard-blue","metal":"guard-steel","wood":"guard-bronze","leather":"guard-binding"},"amethyst-sash","Amethyst","purple",{"cloth":"purple","secondary":"black","metal":"black","wood":"black","leather":"black","trim":"purple"}]
]', '$[*]' COLUMNS (
  itemKey VARCHAR(48) PATH '$[0]',
  itemName VARCHAR(80) PATH '$[1]',
  positionName VARCHAR(12) PATH '$[2]',
  profileId VARCHAR(64) PATH '$[3]',
  digest CHAR(64) PATH '$[4]',
  baseColor VARCHAR(32) PATH '$[5]',
  basePalette JSON PATH '$[6]',
  dyeId VARCHAR(48) PATH '$[7]',
  dyeName VARCHAR(80) PATH '$[8]',
  dyeColor VARCHAR(32) PATH '$[9]',
  palette JSON PATH '$[10]'
)) AS fit
INNER JOIN Item AS garment ON garment.id = BINARY fit.itemKey
  AND BINARY garment.name = BINARY fit.itemName AND garment.slot = BINARY fit.positionName
  AND garment.itemType = 'COSMETIC' AND garment.inShop = FALSE AND garment.hidden = FALSE
  AND garment.preventBattleUsage = TRUE AND garment.canBeTraded = FALSE AND garment.effects = JSON_ARRAY()
  AND BINARY garment.characterProfile = BINARY fit.profileId AND BINARY garment.characterColor = BINARY fit.baseColor
  AND garment.characterMaterialColors = fit.basePalette
INNER JOIN GameAsset AS design ON design.id = BINARY fit.profileId
  AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = BINARY fit.digest
ON DUPLICATE KEY UPDATE id = ItemVariant.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId, variantId)
SELECT actor.userId, IF(garment.slot = 'ITEM', 'ITEM_1', garment.slot), garment.id, dye.id
FROM UserData AS actor
INNER JOIN JSON_TABLE('[
  ["indigo-tie","Indigo Head Tie","HEAD","headband-tied","1b7748e9daeaabc804e12a59cc615e912b6ac060893646f11bb27330d65b3d60","blue",{"cloth":"blue","secondary":"black"},null,null,null,null],
  ["indigo-field-wrap","Indigo Field Wrap","CHEST","field-wrap-top","2846e9028f401a24ac241d2fb081b654b0465a747e20508118df1b1788a7be97","blue",{"cloth":"blue","trim":"white","secondary":"black","leather":"black","gem":"black"},null,null,null,null],
  ["indigo-sandals","Indigo Sandals","FEET","open-toe-training-sandals","bb791b894edacc1f074b8e0e31a8c9158ceb9913e84ecb67992978bf34c71a10","blue",{"cloth":"blue","leather":"black"},null,null,null,null],
  ["deck-warden-trousers","Deck Warden Trousers","LEGS","panelled-field-trousers","1ca54c882dc2ae9235588254b2486582aa08349d3c947852aa27446e0019b36a","black",{"cloth":"black","secondary":"black","leather":"black","metal":"brown"},"silver-joints","Silver Joints","gray",{"cloth":"gray","metal":"silver","secondary":"black","leather":"black"}],
  ["pulse-plate","Pulse Plate","CHEST","plate","65a49e937fe588f563891aa9b95b62b89308925098a3f204cb3c7fe619fdc118","silver",{"metal":"silver","cloth":"black","gem":"blue","leather":"black","trim":"blue"},null,null,null,null],
  ["pulse-boots","Pulse Boots","FEET","footarmour","3673ba339e8865945c024f4c4e9a0f672988e9db5f562505cdb79ed81e1ceb8b","silver",{"metal":"silver","trim":"blue"},null,null,null,null],
  ["indigo-trial-scarf","Indigo Trial Scarf","ITEM","long-field-scarf","43a1cfeedd881353c523c4e8a0263aa3b11fbf660ab8779d1b42faac598cc520","blue",{"cloth":"blue","trim":"black"},null,null,null,null],
  ["indigo-tie","Indigo Head Tie","HEAD","headband-tied","1b7748e9daeaabc804e12a59cc615e912b6ac060893646f11bb27330d65b3d60","blue",{"cloth":"blue","secondary":"black"},"amethyst-tie","Amethyst","purple",{"cloth":"purple","secondary":"black"}],
  ["pulse-plate","Pulse Plate","CHEST","plate","65a49e937fe588f563891aa9b95b62b89308925098a3f204cb3c7fe619fdc118","silver",{"metal":"silver","cloth":"black","gem":"blue","leather":"black","trim":"blue"},"amethyst-plate","Amethyst","black",{"metal":"black","cloth":"black","trim":"purple","leather":"black","gem":"purple"}],
  ["pulse-boots","Pulse Boots","FEET","footarmour","3673ba339e8865945c024f4c4e9a0f672988e9db5f562505cdb79ed81e1ceb8b","silver",{"metal":"silver","trim":"blue"},"amethyst-boots","Amethyst","black",{"metal":"black","trim":"purple"}],
  ["skyglass-sash","Skyglass Sash","WAIST","ragged-guard-sash","32a59ae4ab30694c003ce6998ba044bfea26c0cdf823247e4b0acf0d0886cbd6","guard-blue",{"cloth":"guard-blue","secondary":"guard-blue","trim":"guard-blue","metal":"guard-steel","wood":"guard-bronze","leather":"guard-binding"},"amethyst-sash","Amethyst","purple",{"cloth":"purple","secondary":"black","metal":"black","wood":"black","leather":"black","trim":"purple"}],
  ["deck-warden-trousers","Deck Warden Trousers","LEGS","panelled-field-trousers","1ca54c882dc2ae9235588254b2486582aa08349d3c947852aa27446e0019b36a","black",{"cloth":"black","secondary":"black","leather":"black","metal":"brown"},"night-watch-trousers","Night Watch","black",{"cloth":"black","metal":"gray","leather":"black","secondary":"black"}]
]', '$[*]' COLUMNS (
  itemKey VARCHAR(48) PATH '$[0]',
  itemName VARCHAR(80) PATH '$[1]',
  positionName VARCHAR(12) PATH '$[2]',
  profileId VARCHAR(64) PATH '$[3]',
  digest CHAR(64) PATH '$[4]',
  baseColor VARCHAR(32) PATH '$[5]',
  basePalette JSON PATH '$[6]',
  dyeId VARCHAR(48) PATH '$[7]',
  dyeName VARCHAR(80) PATH '$[8]',
  dyeColor VARCHAR(32) PATH '$[9]',
  palette JSON PATH '$[10]'
)) AS fit ON TRUE
INNER JOIN Item AS garment ON garment.id = BINARY fit.itemKey
  AND BINARY garment.name = BINARY fit.itemName AND garment.slot = BINARY fit.positionName
  AND garment.itemType = 'COSMETIC' AND garment.inShop = FALSE AND garment.hidden = FALSE
  AND garment.preventBattleUsage = TRUE AND garment.canBeTraded = FALSE AND garment.effects = JSON_ARRAY()
  AND BINARY garment.characterProfile = BINARY fit.profileId AND BINARY garment.characterColor = BINARY fit.baseColor
  AND garment.characterMaterialColors = fit.basePalette
INNER JOIN GameAsset AS design ON design.id = BINARY fit.profileId
  AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = BINARY fit.digest
LEFT JOIN ItemVariant AS dye ON dye.id = BINARY fit.dyeId
  AND BINARY dye.itemId = BINARY garment.id AND dye.characterProfile IS NULL
  AND BINARY dye.name = BINARY fit.dyeName AND dye.costType = 'MONEY' AND dye.cost = 0 AND dye.requiredItemId IS NULL
  AND BINARY dye.characterColor = BINARY fit.dyeColor AND dye.characterMaterialColors = fit.palette
WHERE actor.userId IN ('creator-trial-student','creator-trial-genin','creator-trial-chunin')
  AND actor.isAi = TRUE AND actor.isSummon = FALSE
  AND (
    (BINARY actor.userId = 'creator-trial-student'
     AND (fit.dyeId IS NULL OR fit.dyeId = 'silver-joints')
     AND fit.itemKey IN ('indigo-tie','deck-warden-trousers','indigo-field-wrap','indigo-sandals')
     AND BINARY actor.avatar = 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuPc3g1CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b'
     AND BINARY actor.avatarLight = 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrtvrVLqhuJPmdY8zI2ptZXAoEj1c6BMKvrQO')
    OR (BINARY actor.userId = 'creator-trial-genin'
     AND (fit.dyeId IS NULL OR fit.dyeId = 'silver-joints')
     AND fit.itemKey IN ('indigo-tie','deck-warden-trousers','pulse-plate','pulse-boots','indigo-trial-scarf')
     AND BINARY actor.avatar = 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJh2nXBjMfUBdnwAX5LTajlNc4mrgzi0RJtqpM'
     AND BINARY actor.avatarLight = 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJypy1jpukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp')
    OR (BINARY actor.userId = 'creator-trial-chunin'
     AND fit.dyeId IN ('amethyst-tie','amethyst-plate','amethyst-boots','amethyst-sash','night-watch-trousers')
     AND BINARY actor.avatar = 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ53hXBY797jl4ubX8xrRqTZasyMp2WA5eLGUP'
     AND BINARY actor.avatarLight = 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2ME4mqukVH2MI5Lo4ehEfAXvZdcmtWqPg7r')
  )
  AND (fit.dyeId IS NULL OR dye.id IS NOT NULL)
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;

INSERT INTO Item (id, name, description, effects, itemType, rarity, slot, target, image,
  characterProfile, characterColor, characterMaterialColors, inShop, preventBattleUsage, canBeTraded)
SELECT fit.itemKey, fit.itemName, fit.description, JSON_ARRAY(), 'COSMETIC', 'COMMON', fit.positionName, 'SELF',
  design.image, design.id, fit.baseColor, fit.basePalette, FALSE, TRUE, FALSE
FROM JSON_TABLE('[
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"Loose trousers cut for long training sessions."],
  ["field-bindings","Field Wrap Trousers","LEGS","field-wrap-trousers","5ddf1cad578da6f98f6c86ac145c371d1eaf487a00965fa519d19bc5d8bbcbb0","black",{"cloth":"black","secondary":"black","trim":"brown"},"Close wraps keep these trousers in place on the trail."],
  ["outfit-watch-tunic","Watch Tunic","CHEST","tunic-aad010a02b","3999d00d832051ddd1a1c8d2c8748cb045a4b0fe92f54f745de4b2e7667fc293","black",{"cloth":"black","leather":"black","secondary":"black"},"A black tunic with dark leather accents."],
  ["outfit-stone-trail-tunic","Stone Trail Tunic","CHEST","tunic-08a834ade5","0a9660588f285b99246709a641a25c44e136447e338d986b82209980ecad6a0b","brown",{"cloth":"brown","metal":"gray","leather":"brown","secondary":"brown","trim":"black"},"Brown tunic with dark trim and gray metal details."],
  ["outfit-midnight-tunic","Midnight Tunic","CHEST","tunic-499b33e637","b774b87dc3b4ebf0c14d28cacb304ff354233fa912bc4b956898f31d6c3599df","black",{"cloth":"black","secondary":"black","leather":"black"},"A night patrol tunic in black cloth and leather."],
  ["outfit-field-trousers","Field Trousers","LEGS","loose-field-trousers","1c68cde0793ffb272262b3f3eaa4d5627eeadc2fda9d7e24511780198dc44571","black",{"cloth":"black","secondary":"black","trim":"white"},"Loose black field trousers with white trim."],
  ["outfit-strider-vest","Strider Vest","CHEST","segmented-field-vest","8e2df0bf569c08f5ffd8f18b7568d3a1234ec37dbed6a05359fe2d9e0c3a0030","black",{"cloth":"black","secondary":"black","leather":"brown","trim":"black"},"Segmented vest with brown leather fittings."],
  ["outfit-ember-tunic","Ember Tunic","CHEST","tunic-26461ceca3","1803ae69875ebeda1b0cb39d3e4eea5f2afcf3da3feb7ed563c72cc471bdd31f","black",{"cloth":"black","leather":"red","secondary":"black"},"Black tunic accented with red leather."],
  ["outfit-ranger-coat","Ranger Coat","CHEST","long-sleeved-field-coat","858137a581ba7e06bc27989a5f23039a4bb512f1bc106979e93604f703602c2a","black",{"cloth":"black","secondary":"black","trim":"black"},"Long-sleeved field coat in deep black."],
  ["outfit-trail-wrap","Trail Wrap","CHEST","long-sleeved-field-wrap","168c03529701216fa48c28e087f33ed079299db592307df3da080ea3621bc913","black",{"cloth":"black","secondary":"gray","trim":"black"},"A black field wrap with gray accents."],
  ["outfit-tide-wrap","Tide Wrap","CHEST","water-wrap-tunic","d738097e0d4c109c70b8f0d170f5e04917f0cb7629d98c8727159c0a761cf6fe","water-blue",{"cloth":"water-blue","secondary":"water-white","trim":"water-white","gem":"water-white"},"Blue wrap tunic edged in white."],
  ["outfit-winter-guard-vest","Winter Guard Vest","CHEST","close-segmented-armour","5b742990751bd7b90112e772ba55e3f92a48706058afc833dc51846fc1ad8c59","black",{"metal":"gray","cloth":"black","trim":"black","secondary":"black","leather":"black"},"Close-fitting black vest with gray metal panels."],
  ["outfit-gale-robe","Gale Robe","CHEST","wind-robe","07f5b5fd8f6ba06b74c7712e7e49f7cc2c4c25f20e1c77d4712d3bec08e48b9a","black",{"cloth":"black","leather":"wind","secondary":"black","gem":"wind-mark"},"Dark robe with wind markings."],
  ["outfit-court-coat","Court Coat","CHEST","court-coat","1cace9ca7ebefe818b43ac94a359e91ad475c19a6a8373f45c8ccdcca442c12f","red",{"cloth":"red","secondary":"black","trim":"silver","leather":"black"},"A red court coat trimmed with silver."],
  ["outfit-ceremonial-wrap","Ceremonial Wrap","CHEST","ceremonial-wrap","1a3e019008f5447512f34e253289962cf49ac6e00227408abbc1fa15b05f593c","blue",{"cloth":"white","secondary":"blue","trim":"white"},"White ceremonial layers over a blue wrap."],
  ["outfit-tidal-robe","Tidal Robe","CHEST","tide-robe","6f5ba8d97eb8465139e99a11621eb2968eb75004d40d8d1cdf43d0da23a51e8f","tide-blue",{"cloth":"tide-blue","secondary":"tide-light","trim":"tide-gold","leather":"tide-dark"},"A blue robe with pale panels and gold trim."],
  ["outfit-frayed-tunic","Frayed Tunic","CHEST","ragged-wrap-tunic","8d2bb51b38280ee209854f3bc594434ae4bee32cfe95f2214d15d47175d24685","black",{"cloth":"black","secondary":"brown","trim":"brown","leather":"brown"},"A dark wrap tunic with weathered brown trim."],
  ["outfit-scaled-hood","Scaled Hood","HEAD","scaled-guard-hood","994db94a3959e66e3fa92687fdf1e21c71bc7c5a594cd5cae7a508b8eda2a9c2","serpent-iron",{"cloth":"black","metal":"serpent-iron","trim":"green","secondary":"lining","leather":"black"},"An iron gray hood with green edging."]
]', '$[*]' COLUMNS (
  itemKey VARCHAR(48) PATH '$[0]',
  itemName VARCHAR(80) PATH '$[1]',
  positionName VARCHAR(12) PATH '$[2]',
  profileId VARCHAR(64) PATH '$[3]',
  digest CHAR(64) PATH '$[4]',
  baseColor VARCHAR(32) PATH '$[5]',
  basePalette JSON PATH '$[6]',
  description VARCHAR(180) PATH '$[7]'
)) AS fit
INNER JOIN GameAsset AS design ON design.id = BINARY fit.profileId
  AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = BINARY fit.digest
ON DUPLICATE KEY UPDATE id = Item.id;

INSERT INTO ItemVariant (id, itemId, name, image, costType, cost, characterColor, characterMaterialColors, `order`)
SELECT fit.dyeId, garment.id, fit.dyeName, garment.image, 'MONEY', 0, fit.dyeColor, fit.palette, fit.dyeOrder
FROM JSON_TABLE('[
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-ash","Ash","black",{"cloth":"gray","trim":"gray","secondary":"gray"},1],
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-black-cloth","Black Cloth","black",{"cloth":"black","trim":"black","secondary":"black"},2],
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-black-leather","Black Leather","black",{"cloth":"black","secondary":"black","trim":"black","leather":"black"},3],
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-bronze-fittings","Bronze Fittings","black",{"cloth":"black","secondary":"black","trim":"black","metal":"black","leather":"black","wood":"brown","gem":"black"},4],
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-slate-edging","Slate Edging","black",{"cloth":"black","trim":"gray","leather":"black"},5],
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-violet","Violet","purple",{},6],
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-white-edging","White Edging","black",{"cloth":"black","leather":"black","trim":"white"},7],
  ["field-bindings","Field Wrap Trousers","LEGS","field-wrap-trousers","5ddf1cad578da6f98f6c86ac145c371d1eaf487a00965fa519d19bc5d8bbcbb0","black",{"cloth":"black","secondary":"black","trim":"brown"},"field-bindings-black-leather","Black Leather","black",{"cloth":"black","secondary":"black","trim":"black","leather":"black"},1],
  ["field-bindings","Field Wrap Trousers","LEGS","field-wrap-trousers","5ddf1cad578da6f98f6c86ac145c371d1eaf487a00965fa519d19bc5d8bbcbb0","black",{"cloth":"black","secondary":"black","trim":"brown"},"field-bindings-indigo","Indigo","blue",{"cloth":"blue","secondary":"blue","trim":"blue","leather":"blue"},2],
  ["outfit-strider-vest","Strider Vest","CHEST","segmented-field-vest","8e2df0bf569c08f5ffd8f18b7568d3a1234ec37dbed6a05359fe2d9e0c3a0030","black",{"cloth":"black","secondary":"black","leather":"brown","trim":"black"},"outfit-strider-vest-slate","Slate","black",{"cloth":"black","secondary":"gray","leather":"brown","trim":"black"},1],
  ["outfit-strider-vest","Strider Vest","CHEST","segmented-field-vest","8e2df0bf569c08f5ffd8f18b7568d3a1234ec37dbed6a05359fe2d9e0c3a0030","black",{"cloth":"black","secondary":"black","leather":"brown","trim":"black"},"outfit-strider-vest-black-leather","Black Leather","black",{"cloth":"black","secondary":"black","leather":"black","trim":"black"},2],
  ["outfit-ember-tunic","Ember Tunic","CHEST","tunic-26461ceca3","1803ae69875ebeda1b0cb39d3e4eea5f2afcf3da3feb7ed563c72cc471bdd31f","black",{"cloth":"black","leather":"red","secondary":"black"},"outfit-ember-tunic-crimson","Crimson","red",{"cloth":"red","metal":"red","leather":"red","secondary":"red","trim":"black"},1],
  ["outfit-ranger-coat","Ranger Coat","CHEST","long-sleeved-field-coat","858137a581ba7e06bc27989a5f23039a4bb512f1bc106979e93604f703602c2a","black",{"cloth":"black","secondary":"black","trim":"black"},"outfit-ranger-coat-forest","Forest","green",{"cloth":"green","secondary":"green","trim":"brown"},1],
  ["outfit-ranger-coat","Ranger Coat","CHEST","long-sleeved-field-coat","858137a581ba7e06bc27989a5f23039a4bb512f1bc106979e93604f703602c2a","black",{"cloth":"black","secondary":"black","trim":"black"},"outfit-ranger-coat-onyx","Onyx","black",{"cloth":"black","secondary":"black","trim":"black","gem":"black"},2],
  ["outfit-trail-wrap","Trail Wrap","CHEST","long-sleeved-field-wrap","168c03529701216fa48c28e087f33ed079299db592307df3da080ea3621bc913","black",{"cloth":"black","secondary":"gray","trim":"black"},"outfit-trail-wrap-black-leather","Black Leather","black",{"cloth":"black","secondary":"black","trim":"black","leather":"black"},1],
  ["outfit-trail-wrap","Trail Wrap","CHEST","long-sleeved-field-wrap","168c03529701216fa48c28e087f33ed079299db592307df3da080ea3621bc913","black",{"cloth":"black","secondary":"gray","trim":"black"},"outfit-trail-wrap-walnut","Walnut","brown",{"cloth":"brown","secondary":"brown","trim":"black","leather":"brown"},2],
  ["outfit-court-coat","Court Coat","CHEST","court-coat","1cace9ca7ebefe818b43ac94a359e91ad475c19a6a8373f45c8ccdcca442c12f","red",{"cloth":"red","secondary":"black","trim":"silver","leather":"black"},"outfit-court-coat-gold-braid","Gold Braid","red",{"cloth":"red","secondary":"black","trim":"gold","leather":"black"},1],
  ["outfit-court-coat","Court Coat","CHEST","court-coat","1cace9ca7ebefe818b43ac94a359e91ad475c19a6a8373f45c8ccdcca442c12f","red",{"cloth":"red","secondary":"black","trim":"silver","leather":"black"},"outfit-court-coat-royal-purple","Royal Purple","red",{"cloth":"red","secondary":"purple","trim":"gold","metal":"gold","leather":"purple"},2],
  ["deck-warden-trousers","Deck Warden Trousers","LEGS","panelled-field-trousers","1ca54c882dc2ae9235588254b2486582aa08349d3c947852aa27446e0019b36a","black",{"cloth":"black","leather":"black","secondary":"black","metal":"brown"},"deck-warden-trousers-black-fittings","Black Fittings","black",{"cloth":"black","leather":"black","secondary":"black","metal":"black"},4],
  ["outfit-watch-tunic","Watch Tunic","CHEST","tunic-aad010a02b","3999d00d832051ddd1a1c8d2c8748cb045a4b0fe92f54f745de4b2e7667fc293","black",{"cloth":"black","leather":"black","secondary":"black"},"outfit-watch-tunic-white-wraps","White Wraps","black",{"cloth":"black","secondary":"black","leather":"brown","metal":"gray","trim":"black","top":"black","wraps":"white"},1],
  ["outfit-ember-tunic","Ember Tunic","CHEST","tunic-26461ceca3","1803ae69875ebeda1b0cb39d3e4eea5f2afcf3da3feb7ed563c72cc471bdd31f","black",{"cloth":"black","leather":"red","secondary":"black"},"outfit-ember-tunic-charcoal","Charcoal","gray",{"cloth":"black","leather":"brown","secondary":"black"},2],
  ["deck-warden-trousers","Deck Warden Trousers","LEGS","panelled-field-trousers","1ca54c882dc2ae9235588254b2486582aa08349d3c947852aa27446e0019b36a","black",{"cloth":"black","leather":"black","secondary":"black","metal":"brown"},"deck-warden-trousers-brown-leather","Brown Leather","brown",{"cloth":"brown","secondary":"brown","leather":"brown","metal":"gray"},5],
  ["outfit-watch-tunic","Watch Tunic","CHEST","tunic-aad010a02b","3999d00d832051ddd1a1c8d2c8748cb045a4b0fe92f54f745de4b2e7667fc293","black",{"cloth":"black","leather":"black","secondary":"black"},"outfit-watch-tunic-gray-fittings","Gray Fittings","black",{"cloth":"black","metal":"gray","leather":"black","secondary":"black","trim":"black"},2],
  ["outfit-field-trousers","Field Trousers","LEGS","loose-field-trousers","1c68cde0793ffb272262b3f3eaa4d5627eeadc2fda9d7e24511780198dc44571","black",{"cloth":"black","secondary":"black","trim":"white"},"outfit-field-trousers-river-blue","River Blue","blue",{"cloth":"blue","secondary":"blue","trim":"brown"},1],
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-indigo","Indigo","blue",{"cloth":"blue","trim":"blue","secondary":"blue"},8],
  ["outfit-ranger-coat","Ranger Coat","CHEST","long-sleeved-field-coat","858137a581ba7e06bc27989a5f23039a4bb512f1bc106979e93604f703602c2a","black",{"cloth":"black","secondary":"black","trim":"black"},"outfit-ranger-coat-cobalt","Cobalt","blue",{"cloth":"blue","secondary":"black","trim":"gray","gem":"blue"},3],
  ["outfit-midnight-tunic","Midnight Tunic","CHEST","tunic-499b33e637","b774b87dc3b4ebf0c14d28cacb304ff354233fa912bc4b956898f31d6c3599df","black",{"cloth":"black","secondary":"black","leather":"black"},"outfit-midnight-tunic-umber","Umber","brown",{"cloth":"brown","secondary":"brown","leather":"black"},1],
  ["outfit-midnight-tunic","Midnight Tunic","CHEST","tunic-499b33e637","b774b87dc3b4ebf0c14d28cacb304ff354233fa912bc4b956898f31d6c3599df","black",{"cloth":"black","secondary":"black","leather":"black"},"outfit-midnight-tunic-red-leather","Red Leather","black",{"cloth":"black","secondary":"black","leather":"red"},2],
  ["outfit-field-trousers","Field Trousers","LEGS","loose-field-trousers","1c68cde0793ffb272262b3f3eaa4d5627eeadc2fda9d7e24511780198dc44571","black",{"cloth":"black","secondary":"black","trim":"white"},"outfit-field-trousers-weathered","Weathered","gray",{"cloth":"gray","secondary":"black","trim":"gray","leather":"brown"},2],
  ["field-bindings","Field Wrap Trousers","LEGS","field-wrap-trousers","5ddf1cad578da6f98f6c86ac145c371d1eaf487a00965fa519d19bc5d8bbcbb0","black",{"cloth":"black","secondary":"black","trim":"brown"},"field-bindings-walnut","Walnut","brown",{"cloth":"brown","secondary":"brown","trim":"brown","leather":"brown"},3]
]', '$[*]' COLUMNS (
  itemKey VARCHAR(48) PATH '$[0]',
  itemName VARCHAR(80) PATH '$[1]',
  positionName VARCHAR(12) PATH '$[2]',
  profileId VARCHAR(64) PATH '$[3]',
  digest CHAR(64) PATH '$[4]',
  baseColor VARCHAR(32) PATH '$[5]',
  basePalette JSON PATH '$[6]',
  dyeId VARCHAR(48) PATH '$[7]',
  dyeName VARCHAR(80) PATH '$[8]',
  dyeColor VARCHAR(32) PATH '$[9]',
  palette JSON PATH '$[10]',
  dyeOrder INT PATH '$[11]'
)) AS fit
INNER JOIN Item AS garment ON garment.id = BINARY fit.itemKey
  AND BINARY garment.name = BINARY fit.itemName AND garment.slot = BINARY fit.positionName
  AND garment.itemType = 'COSMETIC' AND garment.inShop = FALSE AND garment.hidden = FALSE
  AND garment.preventBattleUsage = TRUE AND garment.canBeTraded = FALSE AND garment.effects = JSON_ARRAY()
  AND BINARY garment.characterProfile = BINARY fit.profileId AND BINARY garment.characterColor = BINARY fit.baseColor
  AND garment.characterMaterialColors = fit.basePalette
INNER JOIN GameAsset AS design ON design.id = BINARY fit.profileId
  AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = BINARY fit.digest
ON DUPLICATE KEY UPDATE id = ItemVariant.id;

INSERT INTO UserCosmeticSlot (userId, slot, itemId, variantId)
SELECT actor.userId, IF(garment.slot = 'ITEM', 'ITEM_1', garment.slot), garment.id, dye.id
FROM JSON_TABLE('[
  ["JBTjl1mvOWRfTPX0Igj03","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-JBTjl1mvOWRfTPX0Igj03-main-d255a2fffa3a.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-JBTjl1mvOWRfTPX0Igj03-thumbnail-4db30c39b6e3.png",0,"field-bindings",null],
  ["I6bph15IwA0--iAwacxIn","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-I6bph15IwA0--iAwacxIn-main-1789ed5e0875.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-I6bph15IwA0--iAwacxIn-thumbnail-d6de605cd022.png",0,"field-bindings",null],
  ["KH1C53S6OQKEDkZT3Ym86","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-KH1C53S6OQKEDkZT3Ym86-main-b6f4b4a661c5.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-KH1C53S6OQKEDkZT3Ym86-thumbnail-8238c4f4b53d.png",0,"field-bindings","field-bindings-indigo"],
  ["ZokDoe5lurxifxdivMmPE","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ZokDoe5lurxifxdivMmPE-main-40774f74fd50.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ZokDoe5lurxifxdivMmPE-thumbnail-5e43ffbbef67.png",0,"training-slacks","training-slacks-bronze-fittings"],
  ["nQMWgYekEooSmiQbm-GqY","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-nQMWgYekEooSmiQbm-GqY-main-36ba9fe26b1b.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-nQMWgYekEooSmiQbm-GqY-thumbnail-ad0a3dcf129c.png",0,"training-slacks","training-slacks-ash"],
  ["5nfTe8PUxNO4ktfL1-OgP","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-5nfTe8PUxNO4ktfL1-OgP-main-4d1117c9265c.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-5nfTe8PUxNO4ktfL1-OgP-thumbnail-3dcd47ca534c.png",0,"training-slacks","training-slacks-black-leather"],
  ["xTfDUSDalduRg43MlcCbO","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-QY69h271Nx9uHrBeR6jwW-main-b2d624ff6f62.webp","https://ui0arpl8sm.ufs.sh/f/thumbnail-6gg4LB4ngFIUeddXEl9nP.png",0,"field-bindings","field-bindings-black-leather"],
  ["Pgf283U2EcKNnhacBQJmV","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Pgf283U2EcKNnhacBQJmV-main-52d39fdd5312.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Pgf283U2EcKNnhacBQJmV-thumbnail-beb2b2e5a12b.png",0,"training-slacks","training-slacks-slate-edging"],
  ["RPyVKLWMVYK6nkznxkJas","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RPyVKLWMVYK6nkznxkJas-main-772821913a45.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RPyVKLWMVYK6nkznxkJas-thumbnail-224a77740a5b.png",1,"training-slacks","training-slacks-slate-edging"],
  ["RWDWENhorIa5zRfeHtOU7","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RWDWENhorIa5zRfeHtOU7-main-772821913a45.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RWDWENhorIa5zRfeHtOU7-thumbnail-224a77740a5b.png",1,"training-slacks","training-slacks-slate-edging"],
  ["WMHV_3jN8BFtJmjdk5zuv","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-WMHV_3jN8BFtJmjdk5zuv-main-0c94404cdae1.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-WMHV_3jN8BFtJmjdk5zuv-thumbnail-9bbd4df5f746.png",0,"field-bindings","field-bindings-black-leather"],
  ["-U_-iIwhGodkqdvc4GPa6","https://ui0arpl8sm.ufs.sh/f/MF86Oy_bOE3NZUQauinAm.webp","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"training-slacks","training-slacks-black-leather"],
  ["1syezT0axWVQVgeOGN-LH","https://ui0arpl8sm.ufs.sh/f/OkZNMz2Mhc63nkBVZ3Lk9.webp","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"training-slacks",null],
  ["3GgiBgw-ysNtvTqvMJYqL","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3GgiBgw-ysNtvTqvMJYqL-main-99d690d91c42.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3GgiBgw-ysNtvTqvMJYqL-thumbnail-6d561baee61a.png",0,"training-slacks","training-slacks-bronze-fittings"],
  ["3LRn9KO0o17R4ojbzvifJ","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3LRn9KO0o17R4ojbzvifJ-main-8778f57b8a4f.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3LRn9KO0o17R4ojbzvifJ-thumbnail-c70c7469c043.png",0,"training-slacks","training-slacks-black-leather"],
  ["3OIqpU6js09tAENONbaKS","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-main-5cda5e3df1ac.webp","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"training-slacks","training-slacks-black-leather"],
  ["76rj7djBShTY9qWtSeqCV","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-QY69h271Nx9uHrBeR6jwW-main-b2d624ff6f62.webp","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"field-bindings","field-bindings-black-leather"],
  ["7QofodAiUwIoM-voiA2p6","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-fDU9jCPZtH7YHbdQPO9RF-main-25d24b15223f.webp","https://ui0arpl8sm.ufs.sh/f/thumbnail-qZjA4HfYN1Uk3tQph7NfF.png",0,"training-slacks","training-slacks-black-leather"],
  ["A65jEDcPuAXRGryWd6_05","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-A65jEDcPuAXRGryWd6_05-main-7d6a53e18c41.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-A65jEDcPuAXRGryWd6_05-thumbnail-97139251fd42.png",0,"training-slacks","training-slacks-slate-edging"],
  ["czs_soa4-j2Qq42Y_E0d9","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-czs_soa4-j2Qq42Y_E0d9-main-3a3127522a1c.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-czs_soa4-j2Qq42Y_E0d9-thumbnail-c5621478df23.png",0,"training-slacks","training-slacks-black-leather"],
  ["d-t1xbnAoIZWEE2F8U8iS","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-d-t1xbnAoIZWEE2F8U8iS-main-ffdb05f48f77.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-d-t1xbnAoIZWEE2F8U8iS-thumbnail-69affe0aa189.png",0,"training-slacks",null],
  ["fDU9jCPZtH7YHbdQPO9RF","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-fDU9jCPZtH7YHbdQPO9RF-main-25d24b15223f.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-fDU9jCPZtH7YHbdQPO9RF-thumbnail-e07350214cd7.png",0,"training-slacks","training-slacks-black-leather"],
  ["fsOWJLJC_ZYA_UTN3vpwh","https://ui0arpl8sm.ufs.sh/f/Y9Fl-qUUSb6HJWuOlHDUx.png","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6Epsi6Q6XFmZi2XnV2EUg-thumbnail-f5af92f09187.png",1,"training-slacks","training-slacks-black-leather"],
  ["Gnt4xRf7oQOcQrA7qGEjX","https://ui0arpl8sm.ufs.sh/f/zp6KUV6D1n_kEJ4C9UHup.png","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"training-slacks","training-slacks-black-leather"],
  ["i388ELXfo2yZhv3m73N3U","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-QY69h271Nx9uHrBeR6jwW-main-b2d624ff6f62.webp","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"field-bindings","field-bindings-black-leather"],
  ["LmDfPrPIIJY-f9hzv7IJE","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-LmDfPrPIIJY-f9hzv7IJE-main-4e5cb7f3ea34.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-LmDfPrPIIJY-f9hzv7IJE-thumbnail-50526a6e56e2.png",0,"training-slacks","training-slacks-black-leather"],
  ["MGpps-kXOFm4aNBYahJ0_","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-MGpps-kXOFm4aNBYahJ0_-main-ae828c004b3c.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-MGpps-kXOFm4aNBYahJ0_-thumbnail-2b72ba4a436f.png",1,"training-slacks","training-slacks-black-leather"],
  ["N44Yprcq9n6exilLmNQm4","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-main-5cda5e3df1ac.webp","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"training-slacks","training-slacks-black-leather"],
  ["QY69h271Nx9uHrBeR6jwW","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-QY69h271Nx9uHrBeR6jwW-main-b2d624ff6f62.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-QY69h271Nx9uHrBeR6jwW-thumbnail-a7302bda6e19.png",0,"field-bindings","field-bindings-black-leather"],
  ["RBW5KsIXmTGR710D2y2Y7","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-main-5cda5e3df1ac.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-thumbnail-d8585a1cbbce.png",0,"training-slacks","training-slacks-black-leather"],
  ["rg-poMY3IBOl3xFrumEaq","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-QY69h271Nx9uHrBeR6jwW-main-b2d624ff6f62.webp","https://ui0arpl8sm.ufs.sh/f/thumbnail-hVNToXdtreQK9btm0qoqn.png",0,"field-bindings","field-bindings-black-leather"],
  ["rPc1p66rO4QaIKpb90KcR","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-QY69h271Nx9uHrBeR6jwW-main-b2d624ff6f62.webp","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"field-bindings","field-bindings-black-leather"],
  ["t4tCdrXKXhQ15l3u4XH-c","https://ui0arpl8sm.ufs.sh/f/content-pIFYUPRaHCsD0ZWO4Kybu-0.webp","https://ui0arpl8sm.ufs.sh/f/thumbnail-tdAPtqoF4bdYxk3jfh6Gb.png",0,"training-slacks","training-slacks-black-cloth"],
  ["tGsYiTfjshyihoFnSuv_e","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-main-5cda5e3df1ac.webp","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"training-slacks","training-slacks-black-leather"],
  ["V1MlOpuen59Qlmscpni3Z","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-main-5cda5e3df1ac.webp","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"training-slacks","training-slacks-black-leather"],
  ["vjEFUJ9mb1zNTuQf4lfXv","https://ui0arpl8sm.ufs.sh/f/FQz_E6Th6IhXnQWWHmJyT.webp","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"training-slacks",null],
  ["zGGtRNO4-Yw8RdQBOvRAG","https://ui0arpl8sm.ufs.sh/f/content-Mze5A3srtyycdxFC-sMwp.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6Epsi6Q6XFmZi2XnV2EUg-thumbnail-f5af92f09187.png",1,"training-slacks","training-slacks-black-leather"],
  ["ZsfRoyJ55Zsay5bHNLMPv","https://ui0arpl8sm.ufs.sh/f/gopYfpegWNAse4ykX4erP.webp","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"training-slacks",null],
  ["6soBZac1Wtx0Rj5A6RChu","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6soBZac1Wtx0Rj5A6RChu-main-89462e9d0206.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6soBZac1Wtx0Rj5A6RChu-thumbnail-14f661cc83cf.png",0,"field-bindings","field-bindings-black-leather"],
  ["mGZm1NTqwcRNkDr5bLsaQ","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-mGZm1NTqwcRNkDr5bLsaQ-main-5f2587d5e159.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-mGZm1NTqwcRNkDr5bLsaQ-thumbnail-8af5cfb86078.png",0,"training-slacks",null],
  ["pUESbqbSQkf8jZ_RIatnC","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-pUESbqbSQkf8jZ_RIatnC-main-0c94404cdae1.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-pUESbqbSQkf8jZ_RIatnC-thumbnail-9bbd4df5f746.png",0,"field-bindings","field-bindings-black-leather"],
  ["IpegVMupW7aKq7qJ0vH3x","https://ui0arpl8sm.ufs.sh/f/55Uzobts_jcI-H_opXvbX.webp","https://ui0arpl8sm.ufs.sh/f/thumbnail-VY33_-DAeQhIm9c6plf0e.png",0,"training-slacks",null],
  ["NEYeMcRUhn_tqNLB3CQ2W","https://ui0arpl8sm.ufs.sh/f/4c0hmOGMzteoNyfD8d6hw.webp","https://ui0arpl8sm.ufs.sh/f/thumbnail-tfTlwP-UZwRrJp4MCDl1o.png",0,"training-slacks",null],
  ["NtHIbTqB1l1LMmQAByVCL","https://ui0arpl8sm.ufs.sh/f/WcRihRlPNO7qFWEsAbpUr.webp","https://ui0arpl8sm.ufs.sh/f/thumbnail-vnf2i5Gwoqzk_HCO6f_3w.png",0,"training-slacks","training-slacks-violet"],
  ["vzGEPajEI7i14flRCd-83","https://ui0arpl8sm.ufs.sh/f/_4klyO6uSAhyewLQ-6qYu.webp","https://ui0arpl8sm.ufs.sh/f/thumbnail-WATKlqdJAijW0gyXlgyqP.png",0,"training-slacks","training-slacks-violet"],
  ["7LMSPoGX6OMdjtpBu0mRs","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7LMSPoGX6OMdjtpBu0mRs-main-8d4c7721b095.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7LMSPoGX6OMdjtpBu0mRs-thumbnail-23da6ea6a113.png",0,"field-bindings","field-bindings-black-leather"],
  ["GMxlkBSJ35CWS48YhKoG6","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-GMxlkBSJ35CWS48YhKoG6-main-43e70c10e0b5.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-GMxlkBSJ35CWS48YhKoG6-thumbnail-e9608c78ae83.png",0,"training-slacks","training-slacks-black-leather"],
  ["jXgvKSBhhLCqhE9t4VzCX","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-jXgvKSBhhLCqhE9t4VzCX-main-f0f6a44e7702.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-jXgvKSBhhLCqhE9t4VzCX-thumbnail-294e732b8700.png",1,"field-bindings","field-bindings-black-leather"],
  ["PyOD1yzV9rtQiiMXwW38H","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-PyOD1yzV9rtQiiMXwW38H-main-2e944dc607fc.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-PyOD1yzV9rtQiiMXwW38H-thumbnail-e1f13bfbf40c.png",0,"training-slacks","training-slacks-white-edging"],
  ["SAZrjNFK30GatL9QsPZlN","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-SAZrjNFK30GatL9QsPZlN-main-4266bd4afe06.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-SAZrjNFK30GatL9QsPZlN-thumbnail-acd4b8defa12.png",0,"training-slacks","training-slacks-slate-edging"],
  ["TOatobUxk7Flq7HWe4EfO","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-TOatobUxk7Flq7HWe4EfO-main-5bd9ce3a2053.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-TOatobUxk7Flq7HWe4EfO-thumbnail-d76cc0527950.png",0,"field-bindings","field-bindings-black-leather"],
  ["XEF1l9ZgsrFqKiPWnanS9","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-XEF1l9ZgsrFqKiPWnanS9-main-9d9406ccd224.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-XEF1l9ZgsrFqKiPWnanS9-thumbnail-9e60e53c71bd.png",0,"field-bindings","field-bindings-black-leather"],
  ["ZBIkFSPX25psvyIS2Is_y","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ZBIkFSPX25psvyIS2Is_y-main-b29d27c797e0.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ZBIkFSPX25psvyIS2Is_y-thumbnail-8053c06f190d.png",0,"training-slacks","training-slacks-black-leather"],
  ["uO4sBfcUGUZ7SYUTEaq4Q","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-uO4sBfcUGUZ7SYUTEaq4Q-main-6a3b200cfb61.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-uO4sBfcUGUZ7SYUTEaq4Q-thumbnail-6b6ec0cb942e.png",0,"training-slacks","training-slacks-black-leather"],
  ["blacksteel-proctor-clone","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-main-fcbea1b32546.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-thumbnail-b6b3f4d1f36b.png",0,"outfit-watch-tunic","outfit-watch-tunic-white-wraps"],
  ["Tpmvt0DPZnIoGM7LFNruG","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-main-fcbea1b32546.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-thumbnail-b6b3f4d1f36b.png",0,"outfit-watch-tunic","outfit-watch-tunic-white-wraps"],
  ["68rxfOxV_k6fD8QetaMBe","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-68rxfOxV_k6fD8QetaMBe-main-6c7a0c968a66.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-68rxfOxV_k6fD8QetaMBe-thumbnail-9ff216bf799c.png",0,"outfit-stone-trail-tunic",null],
  ["7oiYCe2ls73QiFhQVRnEf","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-7oiYCe2ls73QiFhQVRnEf-main-fe5b2d202b62.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-7oiYCe2ls73QiFhQVRnEf-thumbnail-53ae8a99c088.png",0,"outfit-midnight-tunic",null],
  ["4Eo44biJr4J4FaJZk2iCC","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-4Eo44biJr4J4FaJZk2iCC-main-b8baf9507f4a.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-4Eo44biJr4J4FaJZk2iCC-thumbnail-a168b7150187.png",0,"outfit-field-trousers",null],
  ["rKWmoT0Ez1q4r8jEqprWP","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-rKWmoT0Ez1q4r8jEqprWP-main-648922cea9c5.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-rKWmoT0Ez1q4r8jEqprWP-thumbnail-ade046c3a5ce.png",0,"outfit-strider-vest",null],
  ["SJs7nn-cUwy-VtLt_vMwC","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-SJs7nn-cUwy-VtLt_vMwC-main-1ce543afc1c1.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-SJs7nn-cUwy-VtLt_vMwC-thumbnail-079d5f7ad07d.png",0,"outfit-strider-vest","outfit-strider-vest-slate"],
  ["2ZF5jMvECgiNBgrr4icqk","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2ZF5jMvECgiNBgrr4icqk-main-bed7ec52b7fd.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2ZF5jMvECgiNBgrr4icqk-thumbnail-11412b99be5b.png",0,"outfit-strider-vest","outfit-strider-vest-black-leather"],
  ["3K5S1f3bguURTXtIArEkD","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-3K5S1f3bguURTXtIArEkD-main-3d4685f5ea89.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-3K5S1f3bguURTXtIArEkD-thumbnail-f25ea719a7cf.png",1,"outfit-ember-tunic",null],
  ["PdsZeCsshdcStNSl8YlVk","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-PdsZeCsshdcStNSl8YlVk-main-3d4685f5ea89.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-PdsZeCsshdcStNSl8YlVk-thumbnail-f25ea719a7cf.png",0,"outfit-ember-tunic",null],
  ["rMzJyw8eU1EoIDu0C5yei","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-rMzJyw8eU1EoIDu0C5yei-main-3d4685f5ea89.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-rMzJyw8eU1EoIDu0C5yei-thumbnail-f25ea719a7cf.png",0,"outfit-ember-tunic",null],
  ["V8QVNzhZv2V2WXY4npulZ","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-V8QVNzhZv2V2WXY4npulZ-main-3d4685f5ea89.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-V8QVNzhZv2V2WXY4npulZ-thumbnail-f25ea719a7cf.png",0,"outfit-ember-tunic",null],
  ["8Zb-tCyDv56qXWMtYR52O","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-8Zb-tCyDv56qXWMtYR52O-main-863a4993bae9.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-8Zb-tCyDv56qXWMtYR52O-thumbnail-18c2350f16a0.png",0,"outfit-ember-tunic","outfit-ember-tunic-crimson"],
  ["fh8BgCYYChLhPNMFKRZ4I","https://ui0arpl8sm.ufs.sh/f/content-0V_CpyH3J27X49WFr_gHR-0.webp","https://ui0arpl8sm.ufs.sh/f/thumbnail-DR2ABx4bAgudtZcLkOqxn.png",0,"outfit-ranger-coat",null],
  ["mNvh7ddWnV412kGt9zVX8","https://ui0arpl8sm.ufs.sh/f/content-K3PiEiOZOkYKFCwVtHhT3-0.webp","https://ui0arpl8sm.ufs.sh/f/thumbnail-HC7ILE4Kl0gbYMuvaC5CW.png",0,"outfit-ranger-coat","outfit-ranger-coat-forest"],
  ["fv33ZNwcZ_eXFWt-d-yrF","https://ui0arpl8sm.ufs.sh/f/content-AIIydZ6pbGGpU1JTXPNRP-0.webp","https://ui0arpl8sm.ufs.sh/f/thumbnail-adG0NzQWm_h2PD5PQdNls.png",0,"outfit-ranger-coat","outfit-ranger-coat-onyx"],
  ["FQ0ouWe29LXiUficxTACS","https://ui0arpl8sm.ufs.sh/f/content-L-g9faFE3GKLVRSs-LTid-0.webp","https://ui0arpl8sm.ufs.sh/f/thumbnail-Lx9kRwgV8kZZFQcG7AuyA.png",0,"outfit-ranger-coat","outfit-ranger-coat-onyx"],
  ["UoyNTnKCef1MaXXtKT2Qn","https://ui0arpl8sm.ufs.sh/f/wHdMkNhHnxwykGYKLtXXj.webp","https://ui0arpl8sm.ufs.sh/f/wHdMkNhHnxwykGYKLtXXj.webp",0,"outfit-trail-wrap",null],
  ["T7TYehJfXths45JKAutZe","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-T7TYehJfXths45JKAutZe-main-05c6b2e5aa80.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-T7TYehJfXths45JKAutZe-thumbnail-99202f0704e9.png",0,"outfit-trail-wrap","outfit-trail-wrap-black-leather"],
  ["yTHaQ_sdw-JW0C35W-Uo9","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-yTHaQ_sdw-JW0C35W-Uo9-main-6ddffd33c551.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-yTHaQ_sdw-JW0C35W-Uo9-thumbnail-4f1d86bbfbc6.png",0,"outfit-trail-wrap","outfit-trail-wrap-black-leather"],
  ["kHYEy1VxYMXj6etdI0LUW","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-kHYEy1VxYMXj6etdI0LUW-main-31b8c51c1a04.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-kHYEy1VxYMXj6etdI0LUW-thumbnail-8f0fdf671bd2.png",0,"outfit-trail-wrap","outfit-trail-wrap-walnut"],
  ["oLHZBrmZhEg2qpchCblNw","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-oLHZBrmZhEg2qpchCblNw-main-31b8c51c1a04.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-oLHZBrmZhEg2qpchCblNw-thumbnail-8f0fdf671bd2.png",0,"outfit-trail-wrap","outfit-trail-wrap-walnut"],
  ["f8F9ZRiwifvb5qkFVXW0W","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-f8F9ZRiwifvb5qkFVXW0W-main-d5db3c80aea1.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-f8F9ZRiwifvb5qkFVXW0W-thumbnail-a491bce6d674.png",0,"outfit-tide-wrap",null],
  ["h41rnPPTe80DZ4FtIaTuR","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-h41rnPPTe80DZ4FtIaTuR-main-d5db3c80aea1.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-h41rnPPTe80DZ4FtIaTuR-thumbnail-a491bce6d674.png",0,"outfit-tide-wrap",null],
  ["HQV1GGNUAXRia4YAG37Vl","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-HQV1GGNUAXRia4YAG37Vl-main-d5db3c80aea1.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-HQV1GGNUAXRia4YAG37Vl-thumbnail-a491bce6d674.png",0,"outfit-tide-wrap",null],
  ["mOmvJ8_t5TKB4-37vb1-4","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-mOmvJ8_t5TKB4-37vb1-4-main-d5db3c80aea1.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-mOmvJ8_t5TKB4-37vb1-4-thumbnail-a491bce6d674.png",0,"outfit-tide-wrap",null],
  ["WxsmoaAoV0y8vqcWYw96y","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-WxsmoaAoV0y8vqcWYw96y-main-a44d592648f5.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-WxsmoaAoV0y8vqcWYw96y-thumbnail-804a2a725bf9.png",0,"outfit-winter-guard-vest",null],
  ["76agufMNnRmDMqFvfCNhC","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-76agufMNnRmDMqFvfCNhC-main-f66abae157c0.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-76agufMNnRmDMqFvfCNhC-thumbnail-6e29dbdb5015.png",0,"outfit-gale-robe",null],
  ["qbpVUXSCQ43qrxTBVCGhk","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-qbpVUXSCQ43qrxTBVCGhk-main-f66abae157c0.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-qbpVUXSCQ43qrxTBVCGhk-thumbnail-6e29dbdb5015.png",0,"outfit-gale-robe",null],
  ["VidPR8ZOB0NFHfVkAqNKn","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-VidPR8ZOB0NFHfVkAqNKn-main-f66abae157c0.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-VidPR8ZOB0NFHfVkAqNKn-thumbnail-6e29dbdb5015.png",0,"outfit-gale-robe",null],
  ["y5NvXwqU9D7_28loEi9Cf","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-y5NvXwqU9D7_28loEi9Cf-main-f66abae157c0.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-y5NvXwqU9D7_28loEi9Cf-thumbnail-6e29dbdb5015.png",0,"outfit-gale-robe",null],
  ["DzhOZMl_FOPwO8XzqsGhP","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-DzhOZMl_FOPwO8XzqsGhP-main-d0425a869eb2.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-DzhOZMl_FOPwO8XzqsGhP-thumbnail-4d987797f2da.png",0,"outfit-court-coat",null],
  ["FhRaJlJJoBZgYeeqseBmz","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-FhRaJlJJoBZgYeeqseBmz-main-5ff98cfc1881.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-FhRaJlJJoBZgYeeqseBmz-thumbnail-52bb524ddb76.png",0,"outfit-court-coat","outfit-court-coat-gold-braid"],
  ["wIvRTu5-w3t-ztCKLg2_F","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-wIvRTu5-w3t-ztCKLg2_F-main-4b4a6638fc6d.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-wIvRTu5-w3t-ztCKLg2_F-thumbnail-ecc0f8554bd8.png",0,"outfit-court-coat","outfit-court-coat-gold-braid"],
  ["BUxrRsXKaEEPV01CUKbl6","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-BUxrRsXKaEEPV01CUKbl6-main-2cfc68fccf4b.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-BUxrRsXKaEEPV01CUKbl6-thumbnail-7361fd6a3c91.png",0,"outfit-court-coat","outfit-court-coat-royal-purple"],
  ["OJ4mfMTWWr0sITFH8C2Au","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-OJ4mfMTWWr0sITFH8C2Au-main-14aa580ddd66.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-OJ4mfMTWWr0sITFH8C2Au-thumbnail-7d715d4bad61.png",0,"outfit-ceremonial-wrap",null],
  ["Vg5Tqp6mBvOJsm5zPMpdv","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Vg5Tqp6mBvOJsm5zPMpdv-main-6727156fd8c8.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Vg5Tqp6mBvOJsm5zPMpdv-thumbnail-9fe48d3fa557.png",0,"deck-warden-trousers","deck-warden-trousers-black-fittings"],
  ["V2qtmcqQ7encMGIbay1TS","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-V2qtmcqQ7encMGIbay1TS-main-bd36ddc3bbe7.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-V2qtmcqQ7encMGIbay1TS-thumbnail-963eacc528a8.png",1,"deck-warden-trousers","deck-warden-trousers-black-fittings"],
  ["blacksteel-masked-courier","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-main-60ab311f15ee.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-thumbnail-84e05b831101.png",0,"outfit-ember-tunic","outfit-ember-tunic-charcoal"],
  ["blacksteel-smoke-double","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-main-60ab311f15ee.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-thumbnail-84e05b831101.png",0,"outfit-ember-tunic","outfit-ember-tunic-charcoal"],
  ["gocAYWKP6NwO3YXFHfPV_","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-main-60ab311f15ee.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-thumbnail-84e05b831101.png",0,"outfit-ember-tunic","outfit-ember-tunic-charcoal"],
  ["3-2jbHJN_4IjEs4765e91","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3-2jbHJN_4IjEs4765e91-main-d5ad27158537.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3-2jbHJN_4IjEs4765e91-thumbnail-7da75a3faa0f.png",0,"outfit-tidal-robe",null],
  ["bCTTWqMLn_clRjR21aB2N","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-bCTTWqMLn_clRjR21aB2N-main-026fa96d4dcf.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-bCTTWqMLn_clRjR21aB2N-thumbnail-9f0e325d50e3.png",0,"outfit-frayed-tunic",null],
  ["n8EP0t5NN3zhzxXiDdZIY","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-n8EP0t5NN3zhzxXiDdZIY-main-22e643ced031.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-n8EP0t5NN3zhzxXiDdZIY-thumbnail-0fb88ce36df7.png",0,"deck-warden-trousers","deck-warden-trousers-brown-leather"],
  ["97U7ui81xEMFFVz1Isn-z","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-97U7ui81xEMFFVz1Isn-z-main-17401b3d5ba7.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-97U7ui81xEMFFVz1Isn-z-thumbnail-db5af56b34dd.png",0,"outfit-watch-tunic","outfit-watch-tunic-gray-fittings"],
  ["5C-jm87KVb4r0w4NAaOoV","https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzphGdIHUCToatIj3q1EcUVmCM7KRrQ2d4ObS0","https://ui0arpl8sm.ufs.sh/f/thumbnail-VykZ_I33dlu2TwNm9aDiE.png",0,"outfit-scaled-hood",null],
  ["gTGZvqrKmImOlBFDV5BXu","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gTGZvqrKmImOlBFDV5BXu-main-40f58fb8aeb2.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gTGZvqrKmImOlBFDV5BXu-thumbnail-15af2fefe140.png",0,"outfit-field-trousers","outfit-field-trousers-river-blue"],
  ["YGWuZN__c1OD0Y1p2CtI9","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-YGWuZN__c1OD0Y1p2CtI9-main-d20a74dd054d.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-YGWuZN__c1OD0Y1p2CtI9-thumbnail-dbb7d0692a91.png",0,"training-slacks","training-slacks-indigo"],
  ["7T_S65RAV7gVg9AsfKlMK","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7T_S65RAV7gVg9AsfKlMK-main-56947ece2205.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7T_S65RAV7gVg9AsfKlMK-thumbnail-4f06a4726b3a.png",0,"outfit-watch-tunic",null],
  ["dVr5LmHVke0wYz52uWlZr","https://ui0arpl8sm.ufs.sh/f/content-u11nCsXy5LRVZE9WPBdDf-0.webp","https://ui0arpl8sm.ufs.sh/f/thumbnail-ppJ6LtG0E2yfSDNIy1YjC.png",0,"outfit-ranger-coat","outfit-ranger-coat-cobalt"],
  ["-GKFYAZUg1eF-3VnZhDjx","https://ui0arpl8sm.ufs.sh/f/5hcApRbCUCx63H_o_sec8.webp","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"training-slacks","training-slacks-black-leather"],
  ["1orTQQ0Q9XhBvwlSZuzj5","https://ui0arpl8sm.ufs.sh/f/J4iBF7CPC5n3VsHfJZdjf.webp","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"training-slacks","training-slacks-black-leather"],
  ["4cS42hlE24BN8IPse-jLu","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-4cS42hlE24BN8IPse-jLu-main-c8c892adcf3a.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-4cS42hlE24BN8IPse-jLu-thumbnail-37d4d3488077.png",0,"outfit-midnight-tunic","outfit-midnight-tunic-umber"],
  ["7WY2QmiPnbWnir7RPS1X9","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7WY2QmiPnbWnir7RPS1X9-main-eee0b1ddac58.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7WY2QmiPnbWnir7RPS1X9-thumbnail-fc7892e35c65.png",0,"outfit-midnight-tunic","outfit-midnight-tunic-red-leather"],
  ["e5ye0RlN0fManSKdD_k-o","https://ui0arpl8sm.ufs.sh/f/Cw4oE45NzqUlaD620cJNL.webp","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"training-slacks","training-slacks-black-leather"],
  ["pshn-LkaC5vIgI6EOv68I","https://ui0arpl8sm.ufs.sh/f/YqVPKihRQhGql_UbH-GD3.webp","https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",0,"training-slacks","training-slacks-black-leather"],
  ["zkAM4ErznMkOE3ennaAX5","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-zkAM4ErznMkOE3ennaAX5-main-0fa7a327368e.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-zkAM4ErznMkOE3ennaAX5-thumbnail-ea816d884e2e.png",0,"outfit-field-trousers","outfit-field-trousers-weathered"],
  ["6BeNEyxNcPhqcQL3q1KUM","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6BeNEyxNcPhqcQL3q1KUM-main-8f535110b122.webp","https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6BeNEyxNcPhqcQL3q1KUM-thumbnail-4c6052a890e8.png",0,"field-bindings","field-bindings-walnut"]
]', '$[*]' COLUMNS (
  actorId VARCHAR(191) PATH '$[0]',
  portrait VARCHAR(512) PATH '$[1]',
  thumbnail VARCHAR(512) PATH '$[2]',
  summon INT PATH '$[3]',
  itemKey VARCHAR(48) PATH '$[4]',
  dyeId VARCHAR(48) PATH '$[5]'
)) AS uniform
INNER JOIN UserData AS actor ON actor.userId = BINARY uniform.actorId
  AND actor.isAi = TRUE AND actor.isSummon = uniform.summon
  AND BINARY actor.avatar = BINARY uniform.portrait
  AND BINARY actor.avatarLight = BINARY uniform.thumbnail
INNER JOIN JSON_TABLE('[
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},null,null,null,null],
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-ash","Ash","black",{"cloth":"gray","trim":"gray","secondary":"gray"}],
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-black-cloth","Black Cloth","black",{"cloth":"black","trim":"black","secondary":"black"}],
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-black-leather","Black Leather","black",{"cloth":"black","secondary":"black","trim":"black","leather":"black"}],
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-bronze-fittings","Bronze Fittings","black",{"cloth":"black","secondary":"black","trim":"black","metal":"black","leather":"black","wood":"brown","gem":"black"}],
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-slate-edging","Slate Edging","black",{"cloth":"black","trim":"gray","leather":"black"}],
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-violet","Violet","purple",{}],
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-white-edging","White Edging","black",{"cloth":"black","leather":"black","trim":"white"}],
  ["field-bindings","Field Wrap Trousers","LEGS","field-wrap-trousers","5ddf1cad578da6f98f6c86ac145c371d1eaf487a00965fa519d19bc5d8bbcbb0","black",{"cloth":"black","secondary":"black","trim":"brown"},null,null,null,null],
  ["field-bindings","Field Wrap Trousers","LEGS","field-wrap-trousers","5ddf1cad578da6f98f6c86ac145c371d1eaf487a00965fa519d19bc5d8bbcbb0","black",{"cloth":"black","secondary":"black","trim":"brown"},"field-bindings-black-leather","Black Leather","black",{"cloth":"black","secondary":"black","trim":"black","leather":"black"}],
  ["field-bindings","Field Wrap Trousers","LEGS","field-wrap-trousers","5ddf1cad578da6f98f6c86ac145c371d1eaf487a00965fa519d19bc5d8bbcbb0","black",{"cloth":"black","secondary":"black","trim":"brown"},"field-bindings-indigo","Indigo","blue",{"cloth":"blue","secondary":"blue","trim":"blue","leather":"blue"}],
  ["outfit-watch-tunic","Watch Tunic","CHEST","tunic-aad010a02b","3999d00d832051ddd1a1c8d2c8748cb045a4b0fe92f54f745de4b2e7667fc293","black",{"cloth":"black","leather":"black","secondary":"black"},null,null,null,null],
  ["outfit-stone-trail-tunic","Stone Trail Tunic","CHEST","tunic-08a834ade5","0a9660588f285b99246709a641a25c44e136447e338d986b82209980ecad6a0b","brown",{"cloth":"brown","metal":"gray","leather":"brown","secondary":"brown","trim":"black"},null,null,null,null],
  ["outfit-midnight-tunic","Midnight Tunic","CHEST","tunic-499b33e637","b774b87dc3b4ebf0c14d28cacb304ff354233fa912bc4b956898f31d6c3599df","black",{"cloth":"black","secondary":"black","leather":"black"},null,null,null,null],
  ["outfit-field-trousers","Field Trousers","LEGS","loose-field-trousers","1c68cde0793ffb272262b3f3eaa4d5627eeadc2fda9d7e24511780198dc44571","black",{"cloth":"black","secondary":"black","trim":"white"},null,null,null,null],
  ["outfit-strider-vest","Strider Vest","CHEST","segmented-field-vest","8e2df0bf569c08f5ffd8f18b7568d3a1234ec37dbed6a05359fe2d9e0c3a0030","black",{"cloth":"black","secondary":"black","leather":"brown","trim":"black"},null,null,null,null],
  ["outfit-strider-vest","Strider Vest","CHEST","segmented-field-vest","8e2df0bf569c08f5ffd8f18b7568d3a1234ec37dbed6a05359fe2d9e0c3a0030","black",{"cloth":"black","secondary":"black","leather":"brown","trim":"black"},"outfit-strider-vest-slate","Slate","black",{"cloth":"black","secondary":"gray","leather":"brown","trim":"black"}],
  ["outfit-strider-vest","Strider Vest","CHEST","segmented-field-vest","8e2df0bf569c08f5ffd8f18b7568d3a1234ec37dbed6a05359fe2d9e0c3a0030","black",{"cloth":"black","secondary":"black","leather":"brown","trim":"black"},"outfit-strider-vest-black-leather","Black Leather","black",{"cloth":"black","secondary":"black","leather":"black","trim":"black"}],
  ["outfit-ember-tunic","Ember Tunic","CHEST","tunic-26461ceca3","1803ae69875ebeda1b0cb39d3e4eea5f2afcf3da3feb7ed563c72cc471bdd31f","black",{"cloth":"black","leather":"red","secondary":"black"},null,null,null,null],
  ["outfit-ember-tunic","Ember Tunic","CHEST","tunic-26461ceca3","1803ae69875ebeda1b0cb39d3e4eea5f2afcf3da3feb7ed563c72cc471bdd31f","black",{"cloth":"black","leather":"red","secondary":"black"},"outfit-ember-tunic-crimson","Crimson","red",{"cloth":"red","metal":"red","leather":"red","secondary":"red","trim":"black"}],
  ["outfit-ranger-coat","Ranger Coat","CHEST","long-sleeved-field-coat","858137a581ba7e06bc27989a5f23039a4bb512f1bc106979e93604f703602c2a","black",{"cloth":"black","secondary":"black","trim":"black"},null,null,null,null],
  ["outfit-ranger-coat","Ranger Coat","CHEST","long-sleeved-field-coat","858137a581ba7e06bc27989a5f23039a4bb512f1bc106979e93604f703602c2a","black",{"cloth":"black","secondary":"black","trim":"black"},"outfit-ranger-coat-forest","Forest","green",{"cloth":"green","secondary":"green","trim":"brown"}],
  ["outfit-ranger-coat","Ranger Coat","CHEST","long-sleeved-field-coat","858137a581ba7e06bc27989a5f23039a4bb512f1bc106979e93604f703602c2a","black",{"cloth":"black","secondary":"black","trim":"black"},"outfit-ranger-coat-onyx","Onyx","black",{"cloth":"black","secondary":"black","trim":"black","gem":"black"}],
  ["outfit-trail-wrap","Trail Wrap","CHEST","long-sleeved-field-wrap","168c03529701216fa48c28e087f33ed079299db592307df3da080ea3621bc913","black",{"cloth":"black","secondary":"gray","trim":"black"},null,null,null,null],
  ["outfit-trail-wrap","Trail Wrap","CHEST","long-sleeved-field-wrap","168c03529701216fa48c28e087f33ed079299db592307df3da080ea3621bc913","black",{"cloth":"black","secondary":"gray","trim":"black"},"outfit-trail-wrap-black-leather","Black Leather","black",{"cloth":"black","secondary":"black","trim":"black","leather":"black"}],
  ["outfit-trail-wrap","Trail Wrap","CHEST","long-sleeved-field-wrap","168c03529701216fa48c28e087f33ed079299db592307df3da080ea3621bc913","black",{"cloth":"black","secondary":"gray","trim":"black"},"outfit-trail-wrap-walnut","Walnut","brown",{"cloth":"brown","secondary":"brown","trim":"black","leather":"brown"}],
  ["outfit-tide-wrap","Tide Wrap","CHEST","water-wrap-tunic","d738097e0d4c109c70b8f0d170f5e04917f0cb7629d98c8727159c0a761cf6fe","water-blue",{"cloth":"water-blue","secondary":"water-white","trim":"water-white","gem":"water-white"},null,null,null,null],
  ["outfit-winter-guard-vest","Winter Guard Vest","CHEST","close-segmented-armour","5b742990751bd7b90112e772ba55e3f92a48706058afc833dc51846fc1ad8c59","black",{"metal":"gray","cloth":"black","trim":"black","secondary":"black","leather":"black"},null,null,null,null],
  ["outfit-gale-robe","Gale Robe","CHEST","wind-robe","07f5b5fd8f6ba06b74c7712e7e49f7cc2c4c25f20e1c77d4712d3bec08e48b9a","black",{"cloth":"black","leather":"wind","secondary":"black","gem":"wind-mark"},null,null,null,null],
  ["outfit-court-coat","Court Coat","CHEST","court-coat","1cace9ca7ebefe818b43ac94a359e91ad475c19a6a8373f45c8ccdcca442c12f","red",{"cloth":"red","secondary":"black","trim":"silver","leather":"black"},null,null,null,null],
  ["outfit-court-coat","Court Coat","CHEST","court-coat","1cace9ca7ebefe818b43ac94a359e91ad475c19a6a8373f45c8ccdcca442c12f","red",{"cloth":"red","secondary":"black","trim":"silver","leather":"black"},"outfit-court-coat-gold-braid","Gold Braid","red",{"cloth":"red","secondary":"black","trim":"gold","leather":"black"}],
  ["outfit-court-coat","Court Coat","CHEST","court-coat","1cace9ca7ebefe818b43ac94a359e91ad475c19a6a8373f45c8ccdcca442c12f","red",{"cloth":"red","secondary":"black","trim":"silver","leather":"black"},"outfit-court-coat-royal-purple","Royal Purple","red",{"cloth":"red","secondary":"purple","trim":"gold","metal":"gold","leather":"purple"}],
  ["outfit-ceremonial-wrap","Ceremonial Wrap","CHEST","ceremonial-wrap","1a3e019008f5447512f34e253289962cf49ac6e00227408abbc1fa15b05f593c","blue",{"cloth":"white","secondary":"blue","trim":"white"},null,null,null,null],
  ["deck-warden-trousers","Deck Warden Trousers","LEGS","panelled-field-trousers","1ca54c882dc2ae9235588254b2486582aa08349d3c947852aa27446e0019b36a","black",{"cloth":"black","leather":"black","secondary":"black","metal":"brown"},"deck-warden-trousers-black-fittings","Black Fittings","black",{"cloth":"black","leather":"black","secondary":"black","metal":"black"}],
  ["outfit-watch-tunic","Watch Tunic","CHEST","tunic-aad010a02b","3999d00d832051ddd1a1c8d2c8748cb045a4b0fe92f54f745de4b2e7667fc293","black",{"cloth":"black","leather":"black","secondary":"black"},"outfit-watch-tunic-white-wraps","White Wraps","black",{"cloth":"black","secondary":"black","leather":"brown","metal":"gray","trim":"black","top":"black","wraps":"white"}],
  ["outfit-ember-tunic","Ember Tunic","CHEST","tunic-26461ceca3","1803ae69875ebeda1b0cb39d3e4eea5f2afcf3da3feb7ed563c72cc471bdd31f","black",{"cloth":"black","leather":"red","secondary":"black"},"outfit-ember-tunic-charcoal","Charcoal","gray",{"cloth":"black","leather":"brown","secondary":"black"}],
  ["outfit-tidal-robe","Tidal Robe","CHEST","tide-robe","6f5ba8d97eb8465139e99a11621eb2968eb75004d40d8d1cdf43d0da23a51e8f","tide-blue",{"cloth":"tide-blue","secondary":"tide-light","trim":"tide-gold","leather":"tide-dark"},null,null,null,null],
  ["outfit-frayed-tunic","Frayed Tunic","CHEST","ragged-wrap-tunic","8d2bb51b38280ee209854f3bc594434ae4bee32cfe95f2214d15d47175d24685","black",{"cloth":"black","secondary":"brown","trim":"brown","leather":"brown"},null,null,null,null],
  ["deck-warden-trousers","Deck Warden Trousers","LEGS","panelled-field-trousers","1ca54c882dc2ae9235588254b2486582aa08349d3c947852aa27446e0019b36a","black",{"cloth":"black","leather":"black","secondary":"black","metal":"brown"},"deck-warden-trousers-brown-leather","Brown Leather","brown",{"cloth":"brown","secondary":"brown","leather":"brown","metal":"gray"}],
  ["outfit-watch-tunic","Watch Tunic","CHEST","tunic-aad010a02b","3999d00d832051ddd1a1c8d2c8748cb045a4b0fe92f54f745de4b2e7667fc293","black",{"cloth":"black","leather":"black","secondary":"black"},"outfit-watch-tunic-gray-fittings","Gray Fittings","black",{"cloth":"black","metal":"gray","leather":"black","secondary":"black","trim":"black"}],
  ["outfit-scaled-hood","Scaled Hood","HEAD","scaled-guard-hood","994db94a3959e66e3fa92687fdf1e21c71bc7c5a594cd5cae7a508b8eda2a9c2","serpent-iron",{"cloth":"black","metal":"serpent-iron","trim":"green","secondary":"lining","leather":"black"},null,null,null,null],
  ["outfit-field-trousers","Field Trousers","LEGS","loose-field-trousers","1c68cde0793ffb272262b3f3eaa4d5627eeadc2fda9d7e24511780198dc44571","black",{"cloth":"black","secondary":"black","trim":"white"},"outfit-field-trousers-river-blue","River Blue","blue",{"cloth":"blue","secondary":"blue","trim":"brown"}],
  ["training-slacks","Training Slacks","LEGS","loose-training-trousers","d373490008dd620c823ef239662c0e380d75de6edeab8b040c251bd809b710a3","black",{},"training-slacks-indigo","Indigo","blue",{"cloth":"blue","trim":"blue","secondary":"blue"}],
  ["outfit-ranger-coat","Ranger Coat","CHEST","long-sleeved-field-coat","858137a581ba7e06bc27989a5f23039a4bb512f1bc106979e93604f703602c2a","black",{"cloth":"black","secondary":"black","trim":"black"},"outfit-ranger-coat-cobalt","Cobalt","blue",{"cloth":"blue","secondary":"black","trim":"gray","gem":"blue"}],
  ["outfit-midnight-tunic","Midnight Tunic","CHEST","tunic-499b33e637","b774b87dc3b4ebf0c14d28cacb304ff354233fa912bc4b956898f31d6c3599df","black",{"cloth":"black","secondary":"black","leather":"black"},"outfit-midnight-tunic-umber","Umber","brown",{"cloth":"brown","secondary":"brown","leather":"black"}],
  ["outfit-midnight-tunic","Midnight Tunic","CHEST","tunic-499b33e637","b774b87dc3b4ebf0c14d28cacb304ff354233fa912bc4b956898f31d6c3599df","black",{"cloth":"black","secondary":"black","leather":"black"},"outfit-midnight-tunic-red-leather","Red Leather","black",{"cloth":"black","secondary":"black","leather":"red"}],
  ["outfit-field-trousers","Field Trousers","LEGS","loose-field-trousers","1c68cde0793ffb272262b3f3eaa4d5627eeadc2fda9d7e24511780198dc44571","black",{"cloth":"black","secondary":"black","trim":"white"},"outfit-field-trousers-weathered","Weathered","gray",{"cloth":"gray","secondary":"black","trim":"gray","leather":"brown"}],
  ["field-bindings","Field Wrap Trousers","LEGS","field-wrap-trousers","5ddf1cad578da6f98f6c86ac145c371d1eaf487a00965fa519d19bc5d8bbcbb0","black",{"cloth":"black","secondary":"black","trim":"brown"},"field-bindings-walnut","Walnut","brown",{"cloth":"brown","secondary":"brown","trim":"brown","leather":"brown"}]
]', '$[*]' COLUMNS (
  itemKey VARCHAR(48) PATH '$[0]',
  itemName VARCHAR(80) PATH '$[1]',
  positionName VARCHAR(12) PATH '$[2]',
  profileId VARCHAR(64) PATH '$[3]',
  digest CHAR(64) PATH '$[4]',
  baseColor VARCHAR(32) PATH '$[5]',
  basePalette JSON PATH '$[6]',
  dyeId VARCHAR(48) PATH '$[7]',
  dyeName VARCHAR(80) PATH '$[8]',
  dyeColor VARCHAR(32) PATH '$[9]',
  palette JSON PATH '$[10]'
)) AS fit ON BINARY fit.itemKey = BINARY uniform.itemKey AND BINARY fit.dyeId <=> BINARY uniform.dyeId
INNER JOIN Item AS garment ON garment.id = BINARY fit.itemKey
  AND BINARY garment.name = BINARY fit.itemName AND garment.slot = BINARY fit.positionName
  AND garment.itemType = 'COSMETIC' AND garment.inShop = FALSE AND garment.hidden = FALSE
  AND garment.preventBattleUsage = TRUE AND garment.canBeTraded = FALSE AND garment.effects = JSON_ARRAY()
  AND BINARY garment.characterProfile = BINARY fit.profileId AND BINARY garment.characterColor = BINARY fit.baseColor
  AND garment.characterMaterialColors = fit.basePalette
INNER JOIN GameAsset AS design ON design.id = BINARY fit.profileId
  AND design.type = 'CHARACTER' AND design.hidden = FALSE
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.sha256')) = BINARY fit.digest
LEFT JOIN ItemVariant AS dye ON dye.id = BINARY fit.dyeId
  AND BINARY dye.itemId = BINARY garment.id AND dye.characterProfile IS NULL
  AND BINARY dye.name = BINARY fit.dyeName AND dye.costType = 'MONEY' AND dye.cost = 0 AND dye.requiredItemId IS NULL
  AND BINARY dye.characterColor = BINARY fit.dyeColor AND dye.characterMaterialColors = fit.palette
WHERE fit.dyeId IS NULL OR dye.id IS NOT NULL
ON DUPLICATE KEY UPDATE itemId = UserCosmeticSlot.itemId;
