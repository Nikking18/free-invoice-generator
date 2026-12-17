'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { BusinessProfile, Client, ReusableItem, Invoice, BackupData } from '../lib/types';
import {
  getStoredBusinessProfile,
  saveStoredBusinessProfile,
  clearStoredBusinessProfile,
  DEFAULT_BUSINESS_PROFILE,
} from '../lib/storage';
import {
  getAllClients,
  saveClient,
  deleteClient,
  getAllItems,
  saveItem,
  deleteItem,
  seedStarterPresets,
  getAllInvoices,
  saveInvoice,
  deleteInvoice,
  generateNextInvoiceNumber,
  checkAndUpdateOverdueInvoices,
  clearAllAppData,
} from '../lib/db';
import { createBlankInvoice } from '../lib/invoiceDefaults';
import { clearDraftInvoice, loadDraftInvoice, saveDraftInvoice } from '../lib/draft';
import { Header, TabType } from '../components/Header';
import { PrivacyModal } from '../components/PrivacyBanner';
import { InvoiceBuilder } from '../components/InvoiceBuilder';
import { SavedInvoices } from '../components/SavedInvoices';
import { ClientManagement } from '../components/ClientManagement';
import { ItemLibrary } from '../components/ItemLibrary';
import { BusinessSettings } from '../components/BusinessSettings';
import { BackupRestore } from '../components/BackupRestore';
import { FeedbackWidget } from '../components/FeedbackWidget';
import { SiteFooter } from '../components/SiteFooter';
import { useAutoBackupScheduler } from '../hooks/useAutoBackupScheduler';

const PRIVACY_ACK_KEY = 'fig_privacy_ack';

export default function Page() {
  const [activeTab, setActiveTab] = useState<TabType>('builder');
  const [showPrivacyModal, setShowPrivacyModal] = useState<boolean>(false);

  // App Data States
  const [profile, setProfile] = useState<BusinessProfile>(() => {
    if (typeof window !== 'undefined') {
      return getStoredBusinessProfile();
    }
    return DEFAULT_BUSINESS_PROFILE;
  });
  const [clients, setClients] = useState<Client[]>([]);
  const [items, setItems] = useState<ReusableItem[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [currentInvoice, setCurrentInvoice] = useState<Invoice | null>(null);

  // Latest in-progress edits from the builder (kept without re-rendering the whole page on every keystroke)
  const draftRef = useRef<Invoice | null>(null);

  // Background auto-backup runs on every tab, not just the Backup tab
  useAutoBackupScheduler({ businessProfile: profile, clients, items, invoices });

  // Show the privacy notice once (5 seconds after the first visit), then remember the acknowledgement
  useEffect(() => {
    let acknowledged = false;
    try {
      acknowledged = localStorage.getItem(PRIVACY_ACK_KEY) === 'true';
    } catch {
      /* storage blocked */
    }
    if (acknowledged) return;
    const timer = setTimeout(() => setShowPrivacyModal(true), 5000);
    return () => clearTimeout(timer);
  }, []);

  const handleClosePrivacyModal = () => {
    setShowPrivacyModal(false);
    try {
      localStorage.setItem(PRIVACY_ACK_KEY, 'true');
    } catch {
      /* storage blocked */
    }
  };

  // Initialize profile & DB
  useEffect(() => {
    let isMounted = true;
    const prof = getStoredBusinessProfile();

    async function init() {
      try {
        await checkAndUpdateOverdueInvoices();
        const [cls, itms, invs, nextNum] = await Promise.all([
          getAllClients(),
          getAllItems(),
          getAllInvoices(),
          generateNextInvoiceNumber(),
        ]);

        if (!isMounted) return;
        setClients(cls);
        setItems(itms);
        setInvoices(invs);

        const draft = loadDraftInvoice();
        const initialInv = draft ?? createBlankInvoice(prof, nextNum, { withSampleItem: true });
        draftRef.current = initialInv;
        setCurrentInvoice(initialInv);
      } catch (err) {
        console.error('Failed to load initial data:', err);
      }
    }

    void init();

    return () => {
      isMounted = false;
    };
  }, []);

  const refreshClientsList = useCallback(async () => {
    const cls = await getAllClients();
    setClients(cls);
  }, []);

  const refreshItemsList = useCallback(async () => {
    const itms = await getAllItems();
    setItems(itms);
  }, []);

  const refreshInvoicesList = useCallback(async () => {
    const invs = await getAllInvoices();
    setInvoices(invs);
  }, []);

  /** Swap the invoice shown in the builder (also resets the draft buffer). */
  const showInBuilder = useCallback((inv: Invoice) => {
    draftRef.current = inv;
    saveDraftInvoice(inv);
    setCurrentInvoice(inv);
  }, []);

  // Track builder edits so switching tabs or refreshing never loses work
  const handleBuilderChange = useCallback((inv: Invoice) => {
    draftRef.current = inv;
    saveDraftInvoice(inv);
  }, []);

  const handleTabChange = (tab: TabType) => {
    if (activeTab === 'builder' && draftRef.current) {
      setCurrentInvoice(draftRef.current);
    }
    setActiveTab(tab);
  };

  // Save Invoice
  const handleSaveInvoice = async (invoiceToSave: Invoice) => {
    await saveInvoice(invoiceToSave);
    await refreshInvoicesList();
    draftRef.current = invoiceToSave;
    saveDraftInvoice(invoiceToSave);
  };

  // Create New Invoice
  const handleNewInvoiceClick = async (): Promise<Invoice> => {
    const nextNum = await generateNextInvoiceNumber();
    const newInv = createBlankInvoice(profile, nextNum);
    showInBuilder(newInv);
    setActiveTab('builder');
    return newInv;
  };

  // Open Invoice for editing
  const handleOpenInvoice = (inv: Invoice) => {
    showInBuilder(inv);
    setActiveTab('builder');
  };

  // Duplicate Invoice
  const handleDuplicateInvoice = async (inv: Invoice) => {
    const dup: Invoice = {
      ...inv,
      id: `inv-${Date.now()}`,
      invoiceNumber: `${inv.invoiceNumber}-COPY`,
      status: 'Draft',
      amountPaid: 0,
      balanceDue: inv.grandTotal,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await saveInvoice(dup);
    await refreshInvoicesList();
    showInBuilder(dup);
    setActiveTab('builder');
  };

  // Mark invoice as paid
  const handleMarkAsPaid = async (id: string) => {
    const inv = invoices.find((i) => i.id === id);
    if (!inv) return;

    const updated: Invoice = {
      ...inv,
      status: 'Paid',
      amountPaid: inv.grandTotal,
      balanceDue: 0,
      updatedAt: new Date().toISOString(),
    };

    await saveInvoice(updated);
    await refreshInvoicesList();
    if (currentInvoice?.id === id) {
      showInBuilder(updated);
    }
  };

  // Delete Invoice
  const handleDeleteInvoice = async (id: string) => {
    await deleteInvoice(id);
    await refreshInvoicesList();
    if (currentInvoice?.id === id || draftRef.current?.id === id) {
      const nextNum = await generateNextInvoiceNumber();
      showInBuilder(createBlankInvoice(profile, nextNum));
    }
  };

  // Clients CRUD
  const handleSaveClient = async (c: Client) => {
    await saveClient(c);
    await refreshClientsList();
  };

  const handleDeleteClient = async (id: string) => {
    await deleteClient(id);
    await refreshClientsList();
  };

  const handleCreateInvoiceForClient = async (client: Client) => {
    const nextNum = await generateNextInvoiceNumber();
    const base = createBlankInvoice(profile, nextNum);
    showInBuilder({
      ...base,
      clientId: client.id,
      clientName: client.name,
      clientCompany: client.company || '',
      clientEmail: client.email || '',
      clientPhone: client.phone || '',
      clientTaxId: client.taxId || '',
      clientAddress: client.address || '',
    });
    setActiveTab('builder');
  };

  // Items CRUD
  const handleSaveItem = async (it: ReusableItem) => {
    await saveItem(it);
    await refreshItemsList();
  };

  const handleDeleteItem = async (id: string) => {
    await deleteItem(id);
    await refreshItemsList();
  };

  const handleRestorePresets = async () => {
    await seedStarterPresets();
    await refreshItemsList();
  };

  const handleAddItemToInvoice = (item: ReusableItem) => {
    const base = draftRef.current ?? currentInvoice;
    if (!base) return;
    const newLineItem = {
      id: `item-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      description: item.name + (item.description ? ` - ${item.description}` : ''),
      quantity: 1,
      unitType: item.unitType,
      unitPrice: item.defaultUnitPrice,
      discount: 0,
      taxable: item.taxable,
    };
    showInBuilder({ ...base, lineItems: [...base.lineItems, newLineItem] });
    setActiveTab('builder');
  };

  // Profile Save / Clear
  const handleSaveProfile = (newProf: BusinessProfile) => {
    setProfile(newProf);
    saveStoredBusinessProfile(newProf);
  };

  const handleClearProfile = () => {
    setProfile(DEFAULT_BUSINESS_PROFILE);
    clearStoredBusinessProfile();
  };

  // Backup Import & Clear
  const handleImportBackup = async (data: BackupData, mode: 'merge' | 'replace') => {
    if (mode === 'replace') {
      await clearAllAppData();
    }

    const fallbackCurrency = data.businessProfile?.defaultCurrency || profile.defaultCurrency || 'USD';
    const fallbackSymbol = data.businessProfile?.defaultCurrencySymbol || profile.defaultCurrencySymbol || '$';

    if (data.businessProfile) {
      handleSaveProfile(data.businessProfile);
    }

    if (Array.isArray(data.clients)) {
      for (const c of data.clients) {
        await saveClient(c);
      }
    }

    if (Array.isArray(data.items)) {
      for (const it of data.items) {
        await saveItem(it);
      }
    }

    if (Array.isArray(data.invoices)) {
      for (const inv of data.invoices) {
        // Older (v1.0.0) backups have no per-invoice currency — snapshot the backup's profile currency
        await saveInvoice({
          ...inv,
          currencyCode: inv.currencyCode || fallbackCurrency,
          currencySymbol: inv.currencySymbol || fallbackSymbol,
        });
      }
    }

    await refreshClientsList();
    await refreshItemsList();
    await refreshInvoicesList();
  };

  const handleClearAllData = async () => {
    await clearAllAppData();
    clearStoredBusinessProfile();
    clearDraftInvoice();
    setProfile(DEFAULT_BUSINESS_PROFILE);
    setClients([]);
    setItems([]);
    setInvoices([]);
    const nextNum = await generateNextInvoiceNumber();
    showInBuilder(createBlankInvoice(DEFAULT_BUSINESS_PROFILE, nextNum));
    setActiveTab('builder');
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-gray-900 font-sans flex flex-col">
      {/* Main Header & Tab Navigation */}
      <Header activeTab={activeTab} setActiveTab={handleTabChange} savedCount={invoices.length} />

      {/* Main Container - Only mount current activeTab for performance */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 min-h-[850px]">
        {activeTab === 'builder' && currentInvoice && (
          <InvoiceBuilder
            key={currentInvoice.id}
            initialInvoice={currentInvoice}
            businessProfile={profile}
            clients={clients}
            items={items}
            onSaveInvoice={handleSaveInvoice}
            onNewInvoice={handleNewInvoiceClick}
            onRefreshClients={refreshClientsList}
            onChangeInvoice={handleBuilderChange}
          />
        )}

        {activeTab === 'saved' && (
          <SavedInvoices
            invoices={invoices}
            businessProfile={profile}
            onOpenInvoice={handleOpenInvoice}
            onDuplicateInvoice={handleDuplicateInvoice}
            onMarkAsPaid={handleMarkAsPaid}
            onDeleteInvoice={handleDeleteInvoice}
            onCreateNewClick={handleNewInvoiceClick}
          />
        )}

        {activeTab === 'clients' && (
          <ClientManagement
            clients={clients}
            onSaveClient={handleSaveClient}
            onDeleteClient={handleDeleteClient}
            onCreateInvoiceForClient={handleCreateInvoiceForClient}
          />
        )}

        {activeTab === 'items' && (
          <ItemLibrary
            items={items}
            currencySymbol={profile.defaultCurrencySymbol || '$'}
            currencyCode={profile.defaultCurrency || 'USD'}
            onSaveItem={handleSaveItem}
            onDeleteItem={handleDeleteItem}
            onRestorePresets={handleRestorePresets}
            onAddItemToInvoice={handleAddItemToInvoice}
          />
        )}

        {activeTab === 'settings' && (
          <BusinessSettings profile={profile} onSaveProfile={handleSaveProfile} onClearProfile={handleClearProfile} />
        )}

        {activeTab === 'backup' && (
          <BackupRestore
            businessProfile={profile}
            clients={clients}
            items={items}
            invoices={invoices}
            onImportBackup={handleImportBackup}
            onClearAllData={handleClearAllData}
          />
        )}
      </main>

      <SiteFooter onShowPrivacy={() => setShowPrivacyModal(true)} />

      {/* Feedback & Suggestion Widget on bottom-right */}
      <FeedbackWidget />

      {/* Privacy Policy Modal */}
      <PrivacyModal isOpen={showPrivacyModal} onClose={handleClosePrivacyModal} />
    </div>
  );
}
