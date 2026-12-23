import { errors as t } from '../i18n/errors';
/** Opens the chosen picture, with a message of ours when the browser cannot read it. */
export async function readImage(file:File):Promise<ImageBitmap>{
  if(!file.type.startsWith('image/'))throw new Error(t.notAnImage);
  try{return await createImageBitmap(file)}
  // The browser's own message says nothing about what to do.
  catch{throw new Error(t.imageUnreadable)}
}
