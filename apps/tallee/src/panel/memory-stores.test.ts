import { MemoryHistoryStore, MemorySheetStore } from './memory-stores';
import { historyStoreContract, sheetStoreContract } from './store-contract';

sheetStoreContract('MemorySheetStore', (clock) => new MemorySheetStore(clock));
historyStoreContract('MemoryHistoryStore', (limit) => new MemoryHistoryStore(limit));
