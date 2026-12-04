// The only account file that touches AsyncStorage, so the tested helpers stay pure.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { USER_KEYS } from '@/lib/storage-keys';

const DEFAULT_ADDRESS_KEY = USER_KEYS.defaultAddress;

export const readDefaultAddressId = () => AsyncStorage.getItem(DEFAULT_ADDRESS_KEY);

export const saveDefaultAddressId = (id: string) => AsyncStorage.setItem(DEFAULT_ADDRESS_KEY, id);

export const forgetDefaultAddressId = () => AsyncStorage.removeItem(DEFAULT_ADDRESS_KEY);
