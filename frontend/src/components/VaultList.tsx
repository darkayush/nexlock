import React, { useState } from 'react';
import { useVaultStore } from '../store/vault.store.js';
import type { DecryptedItem, VaultItemType } from '../store/vault.store.js';
import { Search, Plus, Globe, CreditCard, FileText, Star, ShieldAlert, Paperclip } from 'lucide-react';
import { formatBytes } from '../utils/fileCrypto.js';

interface VaultListProps {
  activeTab: string;
  selectedItemId: string | null;
  onSelectItem: (item: DecryptedItem) => void;
  onAddItem: (type: VaultItemType) => void;
}

export const VaultList: React.FC<VaultListProps> = ({
  activeTab,
  selectedItemId,
  onSelectItem,
  onAddItem,
}) => {
  const { items, trashItems } = useVaultStore();
  const [searchTerm, setSearchTerm] = useState('');

  // 1. Determine base list (items or trashItems)
  const baseList = activeTab === 'trash' ? trashItems : items;

  // 2. Filter list by tab category
  const categoryFiltered = baseList.filter(item => {
    if (activeTab === 'all' || activeTab === 'trash') return true;
    if (activeTab === 'favorites') return item.favorite;
    return item.type.toLowerCase() === activeTab;
  });

  // 3. Filter list by search term
  const searchFiltered = categoryFiltered.filter(item => {
    const term = searchTerm.toLowerCase();
    const nameMatch = item.name.toLowerCase().includes(term);
    const usernameMatch = item.data.username?.toLowerCase().includes(term) || false;
    const urlMatch = item.data.url?.toLowerCase().includes(term) || false;
    const noteMatch = item.data.notes?.toLowerCase().includes(term) || false;
    const fileMatch = item.data.fileName?.toLowerCase().includes(term) || false;
    return nameMatch || usernameMatch || urlMatch || noteMatch || fileMatch;
  });

  const getTabTitle = () => {
    switch (activeTab) {
      case 'all': return 'All Items';
      case 'login': return 'Logins';
      case 'card': return 'Cards';
      case 'note': return 'Secure Notes';
      case 'file': return 'Files';
      case 'favorites': return 'Favorites';
      case 'trash': return 'Trash';
      default: return 'Vault';
    }
  };

  const getIcon = (type: VaultItemType) => {
    switch (type) {
      case 'LOGIN': return <Globe className="w-4 h-4 text-brand-400" />;
      case 'CARD': return <CreditCard className="w-4 h-4 text-slate-300" />;
      case 'NOTE': return <FileText className="w-4 h-4 text-emerald-400" />;
      case 'FILE': return <Paperclip className="w-4 h-4 text-sky-400" />;
    }
  };

  return (
    <div className={`${selectedItemId ? 'hidden md:flex' : 'flex'} w-full md:w-80 md:border-r border-white/5 bg-slate-950/20 flex-col h-full min-h-0 shrink-0 select-none`}>
      {/* Search Header */}
      <div className="p-4 border-b border-white/5 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-3.5" />
          <input
            type="text"
            placeholder="Search vault..."
            className="w-full bg-slate-900/40 border border-white/5 rounded-xl pl-9 pr-4 py-2.5 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/50 transition-all"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        {activeTab !== 'trash' && (
          <div className="flex gap-1.5">
            <button
              onClick={() => onAddItem('LOGIN')}
              className="flex-1 min-w-0 py-2 md:py-1.5 px-1.5 rounded-lg border border-white/5 bg-slate-900/30 hover:bg-slate-900 text-xs font-semibold text-slate-300 hover:text-white transition-colors flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Login</span>
            </button>
            <button
              onClick={() => onAddItem('CARD')}
              className="flex-1 min-w-0 py-2 md:py-1.5 px-1.5 rounded-lg border border-white/5 bg-slate-900/30 hover:bg-slate-900 text-xs font-semibold text-slate-300 hover:text-white transition-colors flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Card</span>
            </button>
            <button
              onClick={() => onAddItem('NOTE')}
              className="flex-1 min-w-0 py-2 md:py-1.5 px-1.5 rounded-lg border border-white/5 bg-slate-900/30 hover:bg-slate-900 text-xs font-semibold text-slate-300 hover:text-white transition-colors flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Note</span>
            </button>
            <button
              onClick={() => onAddItem('FILE')}
              className="flex-1 min-w-0 py-2 md:py-1.5 px-1.5 rounded-lg border border-white/5 bg-slate-900/30 hover:bg-slate-900 text-xs font-semibold text-slate-300 hover:text-white transition-colors flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>File</span>
            </button>
          </div>
        )}
      </div>

      {/* List items */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        <div className="px-3 py-2 flex justify-between items-center text-xs font-bold text-slate-500 uppercase tracking-widest">
          <span>{getTabTitle()}</span>
          <span className="bg-slate-900 border border-white/5 px-2 py-0.5 rounded-full font-medium">
            {searchFiltered.length}
          </span>
        </div>

        {searchFiltered.length === 0 ? (
          <div className="p-8 text-center text-slate-600 text-sm space-y-1.5 mt-8">
            <ShieldAlert className="w-8 h-8 text-slate-700 mx-auto stroke-[1.5]" />
            <p className="font-medium text-slate-500">No items found</p>
            <p className="text-xs text-slate-600 max-w-[200px] mx-auto">
              {searchTerm ? 'Try adjusting your search query.' : 'Create an item to get started.'}
            </p>
          </div>
        ) : (
          searchFiltered.map(item => {
            const isSelected = selectedItemId === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectItem(item)}
                className={`w-full flex gap-3 p-3 rounded-xl border transition-all text-left group ${
                  isSelected
                    ? 'bg-brand-500/10 border-brand-500/30 text-brand-300 shadow-md shadow-brand-500/5'
                    : 'bg-transparent border-transparent hover:bg-white/5 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center border transition-colors ${
                  isSelected ? 'bg-brand-500/20 border-brand-500/30' : 'bg-slate-900/50 border-white/5'
                }`}>
                  {getIcon(item.type)}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex justify-between items-start gap-1">
                    <span className="font-semibold text-sm truncate text-slate-200 group-hover:text-slate-100 transition-colors">
                      {item.name}
                    </span>
                    {item.favorite && !item.isTrash && (
                      <Star className="w-3.5 h-3.5 text-amber-400 fill-current shrink-0 mt-0.5" />
                    )}
                  </div>
                  <span className="text-xs text-slate-500 truncate block mt-0.5">
                    {item.type === 'LOGIN' && (item.data.username || 'No username')}
                    {item.type === 'CARD' && (item.data.number ? `•••• ${item.data.number.slice(-4)}` : 'No card number')}
                    {item.type === 'FILE' && [item.data.fileName, item.data.size !== undefined ? formatBytes(item.data.size) : ''].filter(Boolean).join(' · ')}
                    {item.type === 'NOTE' && (item.data.notes ? item.data.notes.slice(0, 30) + (item.data.notes.length > 30 ? '...' : '') : 'Empty note')}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
