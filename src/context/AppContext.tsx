import React, { createContext, useContext, useMemo, useRef, useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Localization from 'expo-localization';
import i18n from '@/i18n';
import { ECONOMY } from '@/constants/economy';

export type ListingCategory = 'anything' | 'clothing' | 'material' | 'kids' | 'men' | 'women' | 'service' | 'meeting' | 'tickets' | 'electronics' | 'home' | 'pets' | 'sport' | 'auto';
export type ListingType = 'supply' | 'demand';
export type ContactType = 'chat' | 'phone';

export interface ListingMedia {
  uri: string;
  type: 'image' | 'video';
}

export interface Listing {
  id: string;
  title: string;
  description: string;
  price: number;
  originalPrice?: number;
  category: ListingCategory;
  type: ListingType;
  location: string;
  latitude?: number;
  longitude?: number;
  expiresAt: string; // ISO string representing expiry
  createdAt: string;
  isAnonymous: boolean;
  ownerName: string;
  contactType: ContactType;
  contactInfo: string; // Phone/Telegram or "Súkromný chat Donx"
  media?: ListingMedia[];
  isMine?: boolean; // True if created by current user
  isDemo?: boolean; // True if initial mock listing
  boostedUntil?: string; // ISO time until which the listing is pinned to the top of the board
  resolvedAt?: string; // ISO time the owner marked it handled; resolved listings leave the board
  likes: number;
  isLiked: boolean;
}

export interface Message {
  id: string;
  sender: 'me' | 'them';
  text: string;
  /** ISO time. Messages saved by older builds hold a preformatted clock time instead. */
  timestamp: string;
  mediaUri?: string;
  mediaType?: 'image' | 'video';
}

export interface ChatConversation {
  listingId: string;
  listingTitle: string;
  participantName: string;
  messages: Message[];
  isTyping?: boolean;
}

export interface Transaction {
  id: string;
  type: 'bonus' | 'topup' | 'unlock' | 'create' | 'resolve' | 'boost';
  amount: number;
  timestamp: string;
  listingTitle?: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
}

interface AppContextType {
  listings: Listing[];
  unlockedListings: string[];
  walletBalance: number;
  unlockFee: number;
  chats: ChatConversation[];
  transactions: Transaction[];
  lastClaimedBonus: string | null;
  appLanguage: string;
  appTheme: 'light' | 'dark' | 'system';
  /** Resolves to true when publishing earned the author a coin (the daily cap was not yet reached). */
  createListing: (listing: Omit<Listing, 'id' | 'createdAt' | 'isMine' | 'likes' | 'isLiked'>) => Promise<boolean>;
  deleteListing: (id: string) => Promise<void>;
  /** Marks one of your own listings handled. `rewarded` is false when the daily reward cap was used up. */
  resolveListing: (id: string) => Promise<{ ok: boolean; rewarded: boolean }>;
  boostListing: (id: string) => Promise<'ok' | 'no-coins' | 'invalid'>;
  unlockContact: (id: string) => Promise<boolean>;
  startChat: (listingId: string, listingTitle: string, participantName: string) => Promise<void>;
  sendMessage: (listingId: string, text: string, media?: ListingMedia) => Promise<void>;
  claimDailyBonus: (amount: number) => Promise<boolean>; // returns true if claimed successfully
  setAppLanguage: (lang: string) => Promise<void>;
  setAppTheme: (theme: 'light' | 'dark' | 'system') => Promise<void>;
  resetAllData: () => Promise<void>;
  /** Hides a listing the user reported. There is no server yet, so the report goes nowhere else. */
  reportListing: (id: string) => Promise<void>;
  /** Signs out and erases everything the app stored about the user. Language and theme stay. */
  deleteAccount: () => Promise<void>;
  toggleLike: (listingId: string) => Promise<void>;
  
  // Auth
  currentUser: User | null;
  login: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  isLoginVisible: boolean;
  setLoginVisible: (visible: boolean) => void;
  requireAuth: (callback: () => void) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const STORAGE_KEYS = {
  LISTINGS: '@donx_listings',
  UNLOCKED: '@donx_unlocked',
  BALANCE: '@donx_balance',
  CHATS: '@donx_chats',
  LAST_BONUS: '@donx_last_bonus',
  TRANSACTIONS: '@donx_transactions',
  LANGUAGE: '@donx_language',
  THEME: '@donx_theme',
  USER: '@donx_user',
  HIDDEN: '@donx_hidden',
};

const SUPPORTED_LANGUAGES = ['sk', 'en', 'pl', 'hu', 'uk', 'de'];

/**
 * First of the phone's preferred languages that the app has. Someone whose phone
 * is set to Italian, then German, gets German; with no match at all, English,
 * which more people read than Slovak.
 */
const deviceLanguage = () =>
  Localization.getLocales()
    .map((locale) => locale.languageCode)
    .find((code): code is string => !!code && SUPPORTED_LANGUAGES.includes(code)) ?? 'en';

const getInitialListings = (): Listing[] => {
  const now = Date.now();
  return [
    {
      id: '1',
      title: 'Celodenný skipas Jasná (zvyšok dňa)',
      description: 'Končím skôr, skipas je platný na celé stredisko Jasná Chopok do konca dňa (16:00). Odovzdám priamo na parkovisku Biela Púť.',
      price: 15,
      originalPrice: 59,
      category: 'sport',
      type: 'supply',
      location: 'Jasná - Chopok',
      latitude: 48.9433,
      longitude: 19.5845,
      expiresAt: new Date(now + 4 * 3600 * 1000).toISOString(), // 4 hours from now
      createdAt: new Date(now - 3600000).toISOString(),
      isAnonymous: true,
      ownerName: 'Anonymný Lyžiar',
      contactType: 'chat',
      contactInfo: 'Súkromný chat Donx',
      isDemo: true,
      isMine: false,
      likes: 12,
      isLiked: false,
    },
    {
      id: '2',
      title: 'Dopyt: 2x lístok na koncert IMT Smile v Prešove',
      description: 'Kúpim dva lístky na dnešný večerný koncert v Prešove. Platba v hotovosti alebo na účet pri prevzatí lístkov.',
      price: 25,
      category: 'tickets',
      type: 'demand',
      location: 'Prešov, Amfiteáter',
      latitude: 48.9984,
      longitude: 21.2339,
      expiresAt: new Date(now + 8 * 3600 * 1000).toISOString(), // 8 hours from now
      createdAt: new Date(now - 7200000).toISOString(),
      isAnonymous: false,
      ownerName: 'Martin S.',
      contactType: 'phone',
      contactInfo: '+421 905 123 456',
      isDemo: true,
      isMine: false,
      likes: 3,
      isLiked: true,
    },
    {
      id: '3',
      title: 'Permanentka na plaváreň Žilina (ostáva 5 vstupov)',
      description: 'Predám čipovú permanentku na plaváreň v Žiline. Platnosť je neobmedzená, ostalo na nej ešte 5 vstupov. Osobný odber v centre.',
      price: 12,
      originalPrice: 20,
      category: 'service',
      type: 'supply',
      location: 'Žilina, Mtská krytá plaváreň',
      latitude: 49.2231,
      longitude: 18.7394,
      expiresAt: new Date(now + 72 * 3600 * 1000).toISOString(), // 3 days from now
      createdAt: new Date(now - 14400000).toISOString(),
      isAnonymous: false,
      ownerName: 'Zuzana K.',
      contactType: 'chat',
      contactInfo: 'Súkromný chat Donx',
      isDemo: true,
      isMine: false,
      likes: 8,
      isLiked: false,
    },
    {
      id: '4',
      title: 'Parťák na večerný beh (Chopok / Jasná)',
      description: 'Hľadám niekoho na stredne rýchly beh okolo Vrbického plesa dnes večer. Príjemný pokec a spoločné tempo.',
      price: 0,
      category: 'meeting',
      type: 'demand',
      location: 'Vrbické pleso',
      latitude: 49.07, // approximate — demo data
      longitude: 19.6,
      expiresAt: new Date(now + 2 * 3600 * 1000).toISOString(), // 2 hours from now
      createdAt: new Date(now - 1800000).toISOString(),
      isAnonymous: false,
      ownerName: 'Peter B.',
      contactType: 'phone',
      contactInfo: 'peter.beh@gmail.com',
      isDemo: true,
      isMine: false,
      likes: 4,
      isLiked: false,
    }
  ];
};

/**
 * Brings demo listings saved by an older build up to date.
 *
 * They were seeded once, with a few hours of life, no coordinates and
 * `isMine: true`. So they expired within a day and left the board empty, were
 * counted as the user's own listings, and could not be sorted by distance. This
 * runs on every load and only touches demo entries; listings the user created
 * are never altered.
 */
const refreshDemoListings = (stored: Listing[]): { listings: Listing[]; changed: boolean } => {
  const seed = getInitialListings();
  const now = Date.now();
  let changed = false;

  const next = stored.map((item) => {
    if (!item.isDemo) return item;
    const fresh = seed.find((candidate) => candidate.id === item.id);
    if (!fresh) return item;

    const patch: Partial<Listing> = {};
    if (item.isMine !== false) patch.isMine = false;
    if (item.latitude === undefined) {
      patch.latitude = fresh.latitude;
      patch.longitude = fresh.longitude;
    }
    if (new Date(item.expiresAt).getTime() <= now) {
      patch.expiresAt = fresh.expiresAt;
      patch.createdAt = fresh.createdAt;
    }
    if (Object.keys(patch).length === 0) return item;

    changed = true;
    return { ...item, ...patch };
  });

  return { listings: next, changed };
};

const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

/** How many times a given kind of reward has already been paid out today. */
const rewardsPaidToday = (txs: Transaction[], type: Transaction['type']) =>
  txs.filter((tx) => tx.type === type && tx.amount > 0 && isToday(tx.timestamp)).length;

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [listings, setListings] = useState<Listing[]>([]);
  // Subscribes the provider to language changes so the demo texts below follow them.
  const { i18n: i18nHook } = useTranslation();
  const [unlockedListings, setUnlockedListings] = useState<string[]>([]);
  const [walletBalance, setWalletBalance] = useState<number>(ECONOMY.startingCoins);
  const [chats, setChats] = useState<ChatConversation[]>([]);
  const [hiddenListings, setHiddenListings] = useState<string[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [lastClaimedBonus, setLastClaimedBonus] = useState<string | null>(null);
  
  const [appLanguage, setAppLanguageState] = useState<string>('sk');
  const [appTheme, setAppThemeState] = useState<'light' | 'dark' | 'system'>('system');

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isLoginVisible, setLoginVisible] = useState(false);
  /** Action that asked for a sign-in; runs once the user has signed in. */
  const pendingAuthAction = useRef<(() => void) | null>(null);
  
  /**
   * Coins are a whole-number unit of their own, not a money amount. One coin buys
   * one contact. Keeping them integer is what makes them work in a currency with
   * no decimal places, and what stops them reading as euros to the user.
   */
  const unlockFee = ECONOMY.unlockCost;

  // Load state from AsyncStorage
  useEffect(() => {
    const loadState = async () => {
      try {
        const storedListings = await AsyncStorage.getItem(STORAGE_KEYS.LISTINGS);
        const storedUnlocked = await AsyncStorage.getItem(STORAGE_KEYS.UNLOCKED);
        const storedBalance = await AsyncStorage.getItem(STORAGE_KEYS.BALANCE);
        const storedChats = await AsyncStorage.getItem(STORAGE_KEYS.CHATS);
        const storedLastBonus = await AsyncStorage.getItem(STORAGE_KEYS.LAST_BONUS);
        const storedTransactions = await AsyncStorage.getItem(STORAGE_KEYS.TRANSACTIONS);
        const storedLanguage = await AsyncStorage.getItem(STORAGE_KEYS.LANGUAGE);
        const storedTheme = await AsyncStorage.getItem(STORAGE_KEYS.THEME);
        const storedUser = await AsyncStorage.getItem(STORAGE_KEYS.USER);
        const storedHidden = await AsyncStorage.getItem(STORAGE_KEYS.HIDDEN);

        const initialListings = getInitialListings();

        if (storedListings) {
          const { listings: refreshed, changed } = refreshDemoListings(JSON.parse(storedListings));
          setListings(refreshed);
          if (changed) {
            await AsyncStorage.setItem(STORAGE_KEYS.LISTINGS, JSON.stringify(refreshed));
          }
        } else {
          setListings(initialListings);
          await AsyncStorage.setItem(STORAGE_KEYS.LISTINGS, JSON.stringify(initialListings));
        }

        if (storedUnlocked) {
          setUnlockedListings(JSON.parse(storedUnlocked));
        } else {
          setUnlockedListings([]);
        }

        if (storedBalance) {
          setWalletBalance(parseFloat(storedBalance));
        } else {
          setWalletBalance(ECONOMY.startingCoins);
          await AsyncStorage.setItem(STORAGE_KEYS.BALANCE, String(ECONOMY.startingCoins));
        }

        if (storedChats) {
          setChats(JSON.parse(storedChats));
        } else {
          setChats([]);
        }

        if (storedLastBonus) {
          setLastClaimedBonus(storedLastBonus);
        } else {
          setLastClaimedBonus(null);
        }

        if (storedTransactions) {
          setTransactions(JSON.parse(storedTransactions));
        } else {
          setTransactions([]);
        }

        if (storedHidden) {
          setHiddenListings(JSON.parse(storedHidden));
        }

        const supportedLanguage =
          storedLanguage && SUPPORTED_LANGUAGES.includes(storedLanguage) ? storedLanguage : deviceLanguage();
        
        setAppLanguageState(supportedLanguage);
        await i18n.changeLanguage(supportedLanguage);

        if (storedTheme) {
          setAppThemeState(storedTheme as any);
        } else {
          setAppThemeState('system');
        }

        if (storedUser) {
          setCurrentUser(JSON.parse(storedUser));
        }
      } catch (error) {
        console.error('Failed to load state from storage:', error);
      }
    };

    loadState();
  }, []);

  // Action: Set Language
  const setAppLanguage = async (lang: string) => {
    try {
      setAppLanguageState(lang);
      await i18n.changeLanguage(lang);
      await AsyncStorage.setItem(STORAGE_KEYS.LANGUAGE, lang);
    } catch (error) {
      console.error('Failed to set language:', error);
    }
  };

  // Action: Set Theme
  const setAppTheme = async (themeValue: 'light' | 'dark' | 'system') => {
    try {
      setAppThemeState(themeValue);
      await AsyncStorage.setItem(STORAGE_KEYS.THEME, themeValue);
    } catch (error) {
      console.error('Failed to set theme:', error);
    }
  };

  // Auth Actions
  const login = async (email: string) => {
    const user: User = {
      id: Math.random().toString(),
      email,
      name: email.split('@')[0],
    };
    setCurrentUser(user);
    setLoginVisible(false);
    await AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));

    // Finish what the user was doing when the sign-in sheet came up, e.g. unlocking a
    // contact. Waits for the sheet to slide away: iOS drops an alert shown over it.
    const next = pendingAuthAction.current;
    pendingAuthAction.current = null;
    if (next) setTimeout(next, 600);
  };

  const logout = async () => {
    setCurrentUser(null);
    await AsyncStorage.removeItem(STORAGE_KEYS.USER);
  };

  const requireAuth = (callback: () => void) => {
    if (currentUser) {
      callback();
    } else {
      pendingAuthAction.current = callback;
      setLoginVisible(true);
    }
  };

  // Closing the sign-in sheet without signing in drops the remembered action, so a
  // later sign-in from the profile does not suddenly unlock something.
  useEffect(() => {
    if (!isLoginVisible && !currentUser) pendingAuthAction.current = null;
  }, [isLoginVisible, currentUser]);

  const createListing = async (newListingData: Omit<Listing, 'id' | 'createdAt' | 'isMine' | 'likes' | 'isLiked'>): Promise<boolean> => {
    try {
      const newListing: Listing = {
        ...newListingData,
        id: Math.random().toString(36).substring(2, 9),
        createdAt: new Date().toISOString(),
        isMine: true, // Flag this user created it
        likes: 0,
        isLiked: false,
      };
      
      const updatedListings = [newListing, ...listings];
      setListings(updatedListings);
      await AsyncStorage.setItem(STORAGE_KEYS.LISTINGS, JSON.stringify(updatedListings));

      // Publishing earns a coin, but only a few times a day so the board is not
      // flooded with throwaway listings.
      const earned =
        rewardsPaidToday(transactions, 'create') < ECONOMY.publishRewardsPerDay ? ECONOMY.publishReward : 0;

      const newTx: Transaction = {
        id: Math.random().toString(),
        type: 'create',
        amount: earned,
        timestamp: new Date().toISOString(),
        listingTitle: newListing.title
      };
      const updatedTxs = [newTx, ...transactions];
      setTransactions(updatedTxs);
      await AsyncStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(updatedTxs));

      if (earned > 0) {
        const newBalance = walletBalance + earned;
        setWalletBalance(newBalance);
        await AsyncStorage.setItem(STORAGE_KEYS.BALANCE, String(newBalance));
      }
      return earned > 0;
    } catch (error) {
      console.error('Failed to save listing:', error);
      return false;
    }
  };

  // Action: Toggle Like
  const toggleLike = async (id: string) => {
    try {
      const updatedListings = listings.map(listing => {
        if (listing.id === id) {
          const isLiked = !listing.isLiked;
          const likes = isLiked ? listing.likes + 1 : Math.max(0, listing.likes - 1);
          return { ...listing, isLiked, likes };
        }
        return listing;
      });
      setListings(updatedListings);
      await AsyncStorage.setItem(STORAGE_KEYS.LISTINGS, JSON.stringify(updatedListings));
    } catch (error) {
      console.error('Failed to toggle like:', error);
    }
  };

  // Action: Delete Listing
  const deleteListing = async (id: string) => {
    try {
      const updatedListings = listings.filter((l) => l.id !== id);
      setListings(updatedListings);
      await AsyncStorage.setItem(STORAGE_KEYS.LISTINGS, JSON.stringify(updatedListings));
      
      // Also delete related chat threads if we want, or just leave them
    } catch (error) {
      console.error('Failed to delete listing:', error);
    }
  };

  // Action: mark one of your own listings as handled. Pays a reward until the daily cap.
  const resolveListing = async (id: string): Promise<{ ok: boolean; rewarded: boolean }> => {
    const target = listings.find((l) => l.id === id);
    // Demo listings are never the user's, so they can never be farmed for coins.
    if (!target || !target.isMine || target.isDemo || target.resolvedAt) {
      return { ok: false, rewarded: false };
    }

    try {
      const now = new Date().toISOString();
      const reward =
        rewardsPaidToday(transactions, 'resolve') < ECONOMY.resolveRewardsPerDay ? ECONOMY.resolveReward : 0;

      const updatedListings = listings.map((l) => (l.id === id ? { ...l, resolvedAt: now } : l));
      const newTx: Transaction = {
        id: Math.random().toString(),
        type: 'resolve',
        amount: reward,
        timestamp: now,
        listingTitle: target.title,
      };
      const updatedTxs = [newTx, ...transactions];
      const newBalance = walletBalance + reward;

      setListings(updatedListings);
      setTransactions(updatedTxs);
      setWalletBalance(newBalance);

      await AsyncStorage.setItem(STORAGE_KEYS.LISTINGS, JSON.stringify(updatedListings));
      await AsyncStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(updatedTxs));
      await AsyncStorage.setItem(STORAGE_KEYS.BALANCE, String(newBalance));
      return { ok: true, rewarded: reward > 0 };
    } catch (error) {
      console.error('Failed to resolve listing:', error);
      return { ok: false, rewarded: false };
    }
  };

  // Action: pin one of your own listings to the top of the board for a day.
  const boostListing = async (id: string): Promise<'ok' | 'no-coins' | 'invalid'> => {
    const target = listings.find((l) => l.id === id);
    const now = Date.now();
    if (!target || !target.isMine || target.isDemo || target.resolvedAt) return 'invalid';
    if (new Date(target.expiresAt).getTime() <= now) return 'invalid';
    if (target.boostedUntil && new Date(target.boostedUntil).getTime() > now) return 'invalid';
    if (walletBalance < ECONOMY.boostCost) return 'no-coins';

    try {
      const boostedUntil = new Date(now + ECONOMY.boostHours * 3600 * 1000).toISOString();
      const updatedListings = listings.map((l) => (l.id === id ? { ...l, boostedUntil } : l));
      const newTx: Transaction = {
        id: Math.random().toString(),
        type: 'boost',
        amount: -ECONOMY.boostCost,
        timestamp: new Date(now).toISOString(),
        listingTitle: target.title,
      };
      const updatedTxs = [newTx, ...transactions];
      const newBalance = walletBalance - ECONOMY.boostCost;

      setListings(updatedListings);
      setTransactions(updatedTxs);
      setWalletBalance(newBalance);

      await AsyncStorage.setItem(STORAGE_KEYS.LISTINGS, JSON.stringify(updatedListings));
      await AsyncStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(updatedTxs));
      await AsyncStorage.setItem(STORAGE_KEYS.BALANCE, String(newBalance));
      return 'ok';
    } catch (error) {
      console.error('Failed to boost listing:', error);
      return 'invalid';
    }
  };

  // Action: Unlock Listing Contact
  const unlockContact = async (id: string): Promise<boolean> => {
    if (unlockedListings.includes(id)) {
      return true; // Already unlocked
    }

    if (walletBalance < unlockFee) {
      return false; // Insufficient balance
    }

    try {
      const targetListing = listings.find((l) => l.id === id);
      const newBalance = Math.max(0, walletBalance - unlockFee);
      const newUnlocked = [...unlockedListings, id];

      setWalletBalance(newBalance);
      setUnlockedListings(newUnlocked);

      await AsyncStorage.setItem(STORAGE_KEYS.BALANCE, newBalance.toString());
      await AsyncStorage.setItem(STORAGE_KEYS.UNLOCKED, JSON.stringify(newUnlocked));

      // Log Transaction
      const newTx: Transaction = {
        id: Math.random().toString(),
        type: 'unlock',
        amount: -unlockFee,
        timestamp: new Date().toISOString(),
        listingTitle: targetListing?.title
      };
      const updatedTxs = [newTx, ...transactions];
      setTransactions(updatedTxs);
      await AsyncStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(updatedTxs));

      return true;
    } catch (error) {
      console.error('Failed to unlock contact:', error);
      return false;
    }
  };

  // Action: Start Chat
  const startChat = async (listingId: string, listingTitle: string, participantName: string) => {
    if (chats.some((c) => c.listingId === listingId)) {
      return; // Chat already exists
    }

    const newChat: ChatConversation = {
      listingId,
      listingTitle,
      participantName,
      messages: [
        {
          id: Math.random().toString(),
          sender: 'them',
          text: `Ahoj! Píšeš ohľadom inzerátu "${listingTitle}"?`,
          timestamp: new Date().toISOString(),
        },
      ],
    };

    const updatedChats = [...chats, newChat];
    setChats(updatedChats);
    await AsyncStorage.setItem(STORAGE_KEYS.CHATS, JSON.stringify(updatedChats));
  };

  // Action: Send Message
  const sendMessage = async (listingId: string, text: string, media?: ListingMedia) => {
    const chatIndex = chats.findIndex((c) => c.listingId === listingId);
    if (chatIndex === -1) return;

    const newMessage: Message = {
      id: Math.random().toString(),
      sender: 'me',
      text,
      timestamp: new Date().toISOString(),
      mediaUri: media?.uri,
      mediaType: media?.type,
    };

    const updatedChats = [...chats];
    const targetChat = { ...updatedChats[chatIndex] };
    targetChat.messages = [...targetChat.messages, newMessage];
    
    // Set typing indicator
    targetChat.isTyping = true;
    updatedChats[chatIndex] = targetChat;
    setChats(updatedChats);

    // Save user's message
    await AsyncStorage.setItem(STORAGE_KEYS.CHATS, JSON.stringify(updatedChats));

    // Simulate smart auto-reply
    setTimeout(async () => {
      const activeChats = await AsyncStorage.getItem(STORAGE_KEYS.CHATS);
      const currentChats = activeChats ? JSON.parse(activeChats) : updatedChats;
      const latestChatIndex = currentChats.findIndex((c: ChatConversation) => c.listingId === listingId);
      if (latestChatIndex === -1) return;

      const latestChat = { ...currentChats[latestChatIndex] };

      let replyText = 'Jasné, rozumiem. Dohodneme sa.';
      const category = listings.find((l) => l.id === listingId)?.category;

      if (media) {
        replyText = media.type === 'image' 
          ? 'Super fotka! Vyzerá to dobre.' 
          : 'Pekné video, dikes za detaily.';
      } else {
        if (category === 'sport') {
          if (text.toLowerCase().includes('ahoj') || text.toLowerCase().includes('cau') || text.toLowerCase().includes('zdrav')) {
            replyText = 'Ahoj! Áno, skipas je stále voľný. Budem pri pokladniach na Bielej Púti o 10 minút, odovzdám ti ho.';
          } else if (text.toLowerCase().includes('kedy') || text.toLowerCase().includes('kde') || text.toLowerCase().includes('stret')) {
            replyText = 'Stretnime sa pri hlavnej mape na parkovisku Biela Púť. Mám striebornú bundu a čierne okuliare.';
          } else {
            replyText = 'Dobre, dohodnuté! Zatiaľ čau, čakám ťa tam.';
          }
        } else if (category === 'tickets') {
          if (text.toLowerCase().includes('ahoj') || text.toLowerCase().includes('voln') || text.toLowerCase().includes('listok')) {
            replyText = 'Ahoj, lístky na koncert sú ešte voľné. Môžem ti ich poslať na mail, alebo ak chceš, osobne v Prešove?';
          } else {
            replyText = 'Super, posielam ti QR kód lístka hneď, ako mi cinknú peniaze. Uži si koncert!';
          }
        } else {
          if (text.toLowerCase().includes('ahoj') || text.toLowerCase().includes('voln')) {
            replyText = 'Ahoj! Áno, je to stále aktuálne. Kedy by ti vyhovovalo sa stretnúť/dohodnúť?';
          } else {
            replyText = 'Dohodnuté, platí! Vidíme sa.';
          }
        }
      }

      const replyMessage: Message = {
        id: Math.random().toString(),
        sender: 'them',
        text: replyText,
        timestamp: new Date().toISOString(),
      };

      latestChat.messages = [...latestChat.messages, replyMessage];
      latestChat.isTyping = false;
      
      const nextChats = [...currentChats];
      nextChats[latestChatIndex] = latestChat;
      setChats(nextChats);
      await AsyncStorage.setItem(STORAGE_KEYS.CHATS, JSON.stringify(nextChats));
    }, 2000);
  };

  // Action: Claim Daily Reward
  const claimDailyBonus = async (amount: number): Promise<boolean> => {
    const now = new Date();
    if (lastClaimedBonus) {
      const lastClaimDate = new Date(lastClaimedBonus);
      const diffTime = Math.abs(now.getTime() - lastClaimDate.getTime());
      const diffHours = diffTime / (1000 * 60 * 60);
 
      // Require 24 hours between claims (can set smaller for testing but 24h is default)
      if (diffHours < 24) {
        return false; // Already claimed
      }
    }
 
    const newBalance = walletBalance + Math.round(amount);
    const bonusTimeString = now.toISOString();
 
    setWalletBalance(newBalance);
    setLastClaimedBonus(bonusTimeString);
 
    await AsyncStorage.setItem(STORAGE_KEYS.BALANCE, newBalance.toString());
    await AsyncStorage.setItem(STORAGE_KEYS.LAST_BONUS, bonusTimeString);

    // Log Transaction
    const newTx: Transaction = {
      id: Math.random().toString(),
      type: 'bonus',
      amount,
      timestamp: bonusTimeString
    };
    const updatedTxs = [newTx, ...transactions];
    setTransactions(updatedTxs);
    await AsyncStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(updatedTxs));
 
    return true;
  };

  /** Erases what the user made and earned. Preferences survive only when asked to. */
  const clearData = async (keepPreferences: boolean) => {
    await AsyncStorage.multiRemove([
      STORAGE_KEYS.LISTINGS,
      STORAGE_KEYS.UNLOCKED,
      STORAGE_KEYS.BALANCE,
      STORAGE_KEYS.CHATS,
      STORAGE_KEYS.LAST_BONUS,
      STORAGE_KEYS.TRANSACTIONS,
      STORAGE_KEYS.HIDDEN,
      ...(keepPreferences ? [] : [STORAGE_KEYS.LANGUAGE, STORAGE_KEYS.THEME]),
    ]);

    const initialListings = getInitialListings();

    setListings(initialListings);
    setUnlockedListings([]);
    setWalletBalance(ECONOMY.startingCoins);
    setChats([]);
    setTransactions([]);
    setLastClaimedBonus(null);
    setHiddenListings([]);
    if (!keepPreferences) {
      const language = deviceLanguage();
      setAppLanguageState(language);
      setAppThemeState('system');
      await i18n.changeLanguage(language);
    }

    await AsyncStorage.setItem(STORAGE_KEYS.LISTINGS, JSON.stringify(initialListings));
    await AsyncStorage.setItem(STORAGE_KEYS.BALANCE, String(ECONOMY.startingCoins));
  };

  // Action: Reset Data (for testers; keeps the sign-in)
  const resetAllData = async () => {
    try {
      await clearData(false);
    } catch (error) {
      console.error('Failed to reset state:', error);
    }
  };

  const deleteAccount = async () => {
    try {
      await clearData(true);
      await logout();
    } catch (error) {
      console.error('Failed to delete account:', error);
    }
  };

  const reportListing = async (id: string) => {
    try {
      const updated = hiddenListings.includes(id) ? hiddenListings : [...hiddenListings, id];
      setHiddenListings(updated);
      await AsyncStorage.setItem(STORAGE_KEYS.HIDDEN, JSON.stringify(updated));
    } catch (error) {
      console.error('Failed to hide listing:', error);
    }
  };

  // The demo listings are stored once, in Slovak. Showing them in the active language is a
  // display concern, so the stored copy is left alone and only what the screens receive is swapped.
  const localizedListings = useMemo(
    () =>
      listings
        .filter((item) => !hiddenListings.includes(item.id))
        .map((item) =>
          item.isDemo
            ? {
                ...item,
                title: i18n.t(`demo.${item.id}.title`, { defaultValue: item.title }),
                description: i18n.t(`demo.${item.id}.description`, { defaultValue: item.description }),
              }
            : item
        ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the language is what changes the output
    [listings, hiddenListings, i18nHook.language]
  );

  return (
    <AppContext.Provider
      value={{
        listings: localizedListings,
        unlockedListings,
        walletBalance,
        unlockFee,
        chats,
        transactions,
        lastClaimedBonus,
        appLanguage,
        appTheme,
        createListing,
        deleteListing,
        resolveListing,
        boostListing,
        unlockContact,
        startChat,
        sendMessage,
        claimDailyBonus,
        setAppLanguage,
        setAppTheme,
        resetAllData,
        reportListing,
        deleteAccount,
        toggleLike,
        currentUser,
        login,
        logout,
        isLoginVisible,
        setLoginVisible,
        requireAuth,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
