import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

// Default commission rates by country
const DEFAULT_COMMISSION_FR = 24.0;
const DEFAULT_COMMISSION_ES = 37.0;
const DEFAULT_COMMISSION_IT = 26.0;
const DEFAULT_MINIMUM_MARGIN = 10.0;
const DEFAULT_OPERATIONAL_COST = 0.5;
const DEFAULT_SHIPPING_COST = 1.0;
const DEFAULT_UPS_COST = 1.0;

const SettingsPanel = ({ onClose }) => {
  const [settings, setSettings] = useState({
    commission_fr: DEFAULT_COMMISSION_FR,
    commission_es: DEFAULT_COMMISSION_ES,
    commission_it: DEFAULT_COMMISSION_IT,
    minimum_margin: DEFAULT_MINIMUM_MARGIN,
    operational_cost: DEFAULT_OPERATIONAL_COST,
    shipping_cost: DEFAULT_SHIPPING_COST,
    ups_cost_default: DEFAULT_UPS_COST,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const { user } = useAuth();

  const loadSettings = useCallback(async () => {
    try {
      const { data } = await axios.get(`${API}/settings`, { withCredentials: true });
      setSettings(data);
    } catch (error) {
      toast.error('Failed to load settings');
    } finally {
      setLoading(false);
    }
  }, [setSettings, setLoading]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await axios.post(`${API}/settings`, settings, { withCredentials: true });
      toast.success('Settings saved successfully!');
      onClose();
    } catch (error) {
      toast.error('Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleExportDatabase = async () => {
    setExporting(true);
    try {
      const res = await axios.post(`${API}/admin/backup/export`, null, { withCredentials: true, responseType: 'blob' });
      const match = /filename="?([^";]+)"?/.exec(res.headers['content-disposition'] || '');
      const url = window.URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = match ? match[1] : 'PO_Tool_Full_Backup.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Full database backup downloaded');
    } catch (error) {
      toast.error(error?.response?.status === 403 ? 'Administrator access required' : 'Backup export failed');
    } finally {
      setExporting(false);
    }
  };

  const handleChange = (field, value) => {
    setSettings((prev) => ({
      ...prev,
      [field]: parseFloat(value) || 0,
    }));
  };

  if (loading) {
    return (
      <div className="p-8">
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-gray-200 rounded w-1/3"></div>
          <div className="h-4 bg-gray-200 rounded w-full"></div>
          <div className="h-4 bg-gray-200 rounded w-full"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-8">
      <h2 className="text-2xl font-black mb-2" style={{ fontFamily: "'Cabinet Grotesk', sans-serif" }}>
        THRESHOLD SETTINGS
      </h2>
      <p className="text-sm text-gray-600 mb-6">Configure cost calculation parameters</p>

      <div className="space-y-6">
        {/* Commission Rates */}
        <div>
          <h3 className="text-xs font-mono font-bold uppercase tracking-wider mb-4 text-gray-700">
            Commission Rates (%)
          </h3>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium mb-2">France (FR)</label>
              <input
                type="number"
                step="0.1"
                value={settings.commission_fr}
                onChange={(e) => handleChange('commission_fr', e.target.value)}
                className="w-full px-4 py-2 border-2 border-gray-300 focus:border-black focus:outline-none"
                data-testid="commission-fr-input"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-2">Spain (ES)</label>
              <input
                type="number"
                step="0.1"
                value={settings.commission_es}
                onChange={(e) => handleChange('commission_es', e.target.value)}
                className="w-full px-4 py-2 border-2 border-gray-300 focus:border-black focus:outline-none"
                data-testid="commission-es-input"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-2">Italy (IT)</label>
              <input
                type="number"
                step="0.1"
                value={settings.commission_it}
                onChange={(e) => handleChange('commission_it', e.target.value)}
                className="w-full px-4 py-2 border-2 border-gray-300 focus:border-black focus:outline-none"
                data-testid="commission-it-input"
              />
            </div>
          </div>
        </div>

        {/* Minimum Margin */}
        <div>
          <h3 className="text-xs font-mono font-bold uppercase tracking-wider mb-4 text-gray-700">
            Minimum Margin Threshold
          </h3>
          <div>
            <label className="block text-sm font-medium mb-2">Minimum Margin (%)</label>
            <input
              type="number"
              step="0.1"
              value={settings.minimum_margin}
              onChange={(e) => handleChange('minimum_margin', e.target.value)}
              className="w-full px-4 py-2 border-2 border-gray-300 focus:border-black focus:outline-none"
              data-testid="minimum-margin-input"
            />
            <p className="text-xs text-gray-500 mt-1">Items below this margin will be flagged for review</p>
          </div>
        </div>

        {/* Operational Costs */}
        <div>
          <h3 className="text-xs font-mono font-bold uppercase tracking-wider mb-4 text-gray-700">
            Operational Costs (per unit)
          </h3>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium mb-2">UPS Cost (€)</label>
              <input
                type="number"
                step="0.1"
                value={settings.ups_cost_default}
                onChange={(e) => handleChange('ups_cost_default', e.target.value)}
                className="w-full px-4 py-2 border-2 border-gray-300 focus:border-black focus:outline-none"
                data-testid="ups-cost-input"
              />
              <p className="text-xs text-gray-500 mt-1">Editable per order</p>
            </div>
            <div>
              <label className="block text-sm font-medium mb-2">Operational Cost (€)</label>
              <input
                type="number"
                step="0.1"
                value={settings.operational_cost}
                onChange={(e) => handleChange('operational_cost', e.target.value)}
                className="w-full px-4 py-2 border-2 border-gray-300 focus:border-black focus:outline-none"
                data-testid="operational-cost-input"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-2">Shipping Cost (€)</label>
              <input
                type="number"
                step="0.1"
                value={settings.shipping_cost}
                onChange={(e) => handleChange('shipping_cost', e.target.value)}
                className="w-full px-4 py-2 border-2 border-gray-300 focus:border-black focus:outline-none"
                data-testid="shipping-cost-input"
              />
            </div>
          </div>
        </div>
      </div>

      {user?.role === 'admin' && (
        <div className="mt-8 border-2 border-gray-300 p-4" data-testid="database-backup-section">
          <h3 className="text-xs font-mono font-bold uppercase tracking-wider mb-2 text-gray-700">
            Database Backup &amp; Restore
          </h3>
          <p className="text-xs text-gray-500 mb-3">
            Downloads one ZIP with every collection (lossless), a manifest with record counts and checksums, and a
            restore script. Secrets and password hashes are excluded. Read-only: no data is changed.
          </p>
          <button
            onClick={handleExportDatabase}
            disabled={exporting}
            className="px-6 py-2 bg-blue-600 text-white font-mono font-bold uppercase tracking-wider hover:bg-blue-700 transition-colors disabled:opacity-50"
            data-testid="export-full-database-button"
          >
            {exporting ? 'Exporting...' : 'Export Full Database'}
          </button>
        </div>
      )}

      <div className="mt-8 flex gap-4">
        <button
          onClick={handleSave}
          disabled={saving}
          className="flex-1 bg-black text-white py-3 font-mono font-bold uppercase tracking-wider hover:bg-gray-800 transition-colors disabled:opacity-50"
          style={{ boxShadow: saving ? 'none' : '4px 4px 0px 0px rgba(0,0,0,1)' }}
          data-testid="save-settings-button"
        >
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
        <button
          onClick={onClose}
          className="px-6 py-3 border-2 border-black font-mono font-bold uppercase tracking-wider hover:bg-gray-100 transition-colors"
          data-testid="cancel-settings-button"
        >
          Cancel
        </button>
      </div>
    </div>
  );
};

export default SettingsPanel;
