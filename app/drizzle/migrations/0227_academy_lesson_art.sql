UPDATE Quest q
JOIN (
  SELECT 'academy-combat-01' AS questId, 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmSA35BHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap' AS image
  UNION ALL SELECT 'academy-combat-02', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyfdPE9ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp'
  UNION ALL SELECT 'academy-combat-03', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCDGGbj26OYrIJuNP1pvSyz29edFtKbngjRcA'
  UNION ALL SELECT 'academy-combat-04', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJG3rBeuRfoVrha0LP4mAS5KM7wtiZbUNXJxdC'
  UNION ALL SELECT 'academy-combat-05', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhkyBEvMfUBdnwAX5LTajlNc4mrgzi0RJtqpM'
  UNION ALL SELECT 'academy-combat-06', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc4ekTMSnxBpQqGNDcTHbLmYz8uXAl3oa54ti'
  UNION ALL SELECT 'academy-combat-07', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCm9i9026OYrIJuNP1pvSyz29edFtKbngjRcA'
  UNION ALL SELECT 'academy-combat-08', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgTgUmPcU9cpECTimBdjaqbNn7vQsxGR1wLk4'
  UNION ALL SELECT 'academy-combat-09', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCIXFQxyV3OvUJQExAi0bGoIZDF74LqSnHRd'
  UNION ALL SELECT 'academy-combat-10', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzaFs8PemvaQu94EYJs8HpxVzofny6iPtbgCZ'
  UNION ALL SELECT 'academy-combat-11', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHbjtasQvYURJhgs76VZtf9wxpMa13Cq0iOnr'
  UNION ALL SELECT 'academy-combat-12', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFx0jDVG2iOewJtjGzvNcmEX3TBnoSfMDZPH4'
  UNION ALL SELECT 'academy-combat-13', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIumbyVxfOewksxBoS1HQCihpL7c42Ky9uUFv'
  UNION ALL SELECT 'academy-combat-14', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qdXiMV797jl4ubX8xrRqTZasyMp2WA5eLGU'
  UNION ALL SELECT 'academy-combat-15', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmBuKI6HE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap'
  UNION ALL SELECT 'academy-combat-16', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzP9vf8emvaQu94EYJs8HpxVzofny6iPtbgCZ'
  UNION ALL SELECT 'academy-combat-17', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUIz7c0MfUBdnwAX5LTajlNc4mrgzi0RJtqp'
  UNION ALL SELECT 'academy-combat-18', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc8D5zIASnxBpQqGNDcTHbLmYz8uXAl3oa54t'
  UNION ALL SELECT 'academy-combat-19', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdJ5K3CP62PI3ciLaYzgVX8FopBADxSrGmvQl'
  UNION ALL SELECT 'academy-combat-20', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQFBYkmojJ0EqeDCvBrNmZaXVdY97gSpOWiA'
  UNION ALL SELECT 'academy-combat-21', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJydB0i1ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp'
  UNION ALL SELECT 'academy-combat-22', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzxnyjDemvaQu94EYJs8HpxVzofny6iPtbgCZ'
  UNION ALL SELECT 'academy-combat-23', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6iF2PODfT5pyNCaUruzhPtAJqb8Kj9mc1nlH'
  UNION ALL SELECT 'academy-combat-24', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJE1S9IBLfKL5D7TAFe29bymSaPCIQ846MdzGg'
  UNION ALL SELECT 'academy-combat-25', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGZAt84RfoVrha0LP4mAS5KM7wtiZbUNXJxdC'
  UNION ALL SELECT 'academy-combat-26', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjMecVYHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A'
  UNION ALL SELECT 'academy-combat-27', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPARdXfLpKeUGyX2kj6u45AOQiSa1zYH0mqZo'
) AS art ON art.questId = q.id
SET q.image = art.image, q.updatedAt = CURRENT_TIMESTAMP(3)
WHERE q.questType = 'starter'
  AND q.image = 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5kYqQv797jl4ubX8xrRqTZasyMp2WA5eLGUP.webp';
