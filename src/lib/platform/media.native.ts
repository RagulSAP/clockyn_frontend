/**
 * Media — NATIVE implementation (expo-image-picker, expo-document-picker).
 */
import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { mimeFromFileName } from './fileNames';
import { normalizePickedImage } from './imageNormalize';
import {
  DEFAULT_IMAGE_QUALITY,
  MediaPermissionError,
  type PickDocumentOptions,
  type PickImageOptions,
  type PickedDocument,
  type PickedImage,
} from './media.types';
import { waitForModalsToClose } from './modalGate';
import { requestPermission } from './permissions.native';

export * from './media.types';

/**
 * iOS cannot present a system picker while one of our sheets / dialogs is still on screen or being dismissed (the picker never
 * appears and the screen looks frozen). Menus close their sheet and start the picker in the same tap, so wait for the sheet first.
 */
async function beforeNativePicker(): Promise<void> {
  if (Platform.OS === 'ios') await waitForModalsToClose();
}

export async function pickImage(opts: PickImageOptions = {}): Promise<PickedImage | null> {
  await beforeNativePicker();
  const source = opts.source ?? 'library';
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    allowsEditing: opts.allowsEditing ?? false,
    quality: opts.quality ?? DEFAULT_IMAGE_QUALITY,
    exif: false,
  };
  let result: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    if (!(await requestPermission('camera'))) throw new MediaPermissionError('camera');
    result = await ImagePicker.launchCameraAsync(options);
  } else {
    // The system photo picker needs no runtime permission on current Android/iOS.
    result = await ImagePicker.launchImageLibraryAsync(options);
  }
  if (result.canceled || result.assets.length === 0) return null;
  const a = result.assets[0];
  const fileName = a.fileName ?? `image_${Date.now()}.jpg`;
  // iPhones may hand over HEIC / HEIF: every image leaves here as JPEG or PNG (the original on any failure).
  return normalizePickedImage({
    uri: a.uri,
    mimeType: a.mimeType ?? mimeFromFileName(fileName),
    fileName,
    width: a.width,
    height: a.height,
  });
}

export async function pickDocument(opts: PickDocumentOptions = {}): Promise<PickedDocument | null> {
  await beforeNativePicker();
  const result = await DocumentPicker.getDocumentAsync({
    type: opts.type ?? '*/*',
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || result.assets.length === 0) return null;
  const a = result.assets[0];
  return { uri: a.uri, name: a.name, mimeType: a.mimeType ?? mimeFromFileName(a.name), size: a.size };
}
