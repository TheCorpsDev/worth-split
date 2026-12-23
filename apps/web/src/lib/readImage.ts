/** Opens the chosen picture, with an Italian message when the browser cannot read it. */
export async function readImage(file:File):Promise<ImageBitmap>{
  if(!file.type.startsWith('image/'))throw new Error('Scegli un file immagine.');
  try{return await createImageBitmap(file)}
  // The browser's own message is in English and says nothing about what to do.
  catch{throw new Error('Non riesco ad aprire questa immagine. Provane un’altra, in formato JPG o PNG.')}
}
