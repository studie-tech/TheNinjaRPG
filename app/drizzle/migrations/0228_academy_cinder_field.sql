INSERT INTO GameAsset (id, name, type, image, url, hidden, folder)
VALUES ('academy-cinder-field', 'Cinder Field', 'STATIC',
  'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnC4sBcmojJ0EqeDCvBrNmZaXVdY97gSpOWiA',
  'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnC4sBcmojJ0EqeDCvBrNmZaXVdY97gSpOWiA', 0, 'Academy'),
  ('academy-training-barrier', 'Training Barricade', 'STATIC',
  'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7FdUngXKPBOUWGyFuM4DlL1v5HNTZhkte0z6',
  'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7FdUngXKPBOUWGyFuM4DlL1v5HNTZhkte0z6', 0, 'Academy')
ON DUPLICATE KEY UPDATE id = GameAsset.id;
