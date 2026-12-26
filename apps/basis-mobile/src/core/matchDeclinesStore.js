/**
 * The phone's "not for me" list (the shared `createMatchDeclines` over AsyncStorage, sealed): ONE instance for the
 * board that writes it, the matcher that reads it and the profile screen that lists the stopped labels.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createMatchDeclines, asyncStorageMatchDeclinesIo } from '../../../basis/src/v2/matchDeclines.js';

export const matchDeclines = createMatchDeclines(asyncStorageMatchDeclinesIo(AsyncStorage));
