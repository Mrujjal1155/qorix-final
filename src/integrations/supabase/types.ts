export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      admin_stock_exports: {
        Row: {
          admin_user_id: string
          created_at: string
          deleted_at: string | null
          expires_at: string
          id: string
          product_id: string
          stock_ids: string[]
        }
        ComputedFields: never
        Insert: {
          admin_user_id: string
          created_at?: string
          deleted_at?: string | null
          expires_at?: string
          id?: string
          product_id: string
          stock_ids: string[]
        }
        Update: {
          admin_user_id?: string
          created_at?: string
          deleted_at?: string | null
          expires_at?: string
          id?: string
          product_id?: string
          stock_ids?: string[]
        }
        Relationships: []
      }
      approved_vendors: {
        Row: {
          application_id: string
          created_at: string
          is_active: boolean
          telegram_id: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          created_at?: string
          is_active?: boolean
          telegram_id: number
          updated_at?: string
        }
        Update: {
          application_id?: string
          created_at?: string
          is_active?: boolean
          telegram_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "approved_vendors_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "vendor_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      binance_credentials: {
        Row: {
          api_key: string
          api_secret: string
          id: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          api_key?: string
          api_secret?: string
          id?: number
          updated_at?: string
        }
        Update: {
          api_key?: string
          api_secret?: string
          id?: number
          updated_at?: string
        }
        Relationships: []
      }
      binance_deposits: {
        Row: {
          address: string | null
          amount_usdt: number
          created_at: string
          expires_at: string
          id: string
          kind: string
          meta: NonNullable<Json>
          network: string | null
          status: string
          telegram_id: number
          tx_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          amount_usdt?: number
          created_at?: string
          expires_at?: string
          id?: string
          kind?: string
          meta?: NonNullable<Json>
          network?: string | null
          status?: string
          telegram_id: number
          tx_id?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          amount_usdt?: number
          created_at?: string
          expires_at?: string
          id?: string
          kind?: string
          meta?: NonNullable<Json>
          network?: string | null
          status?: string
          telegram_id?: number
          tx_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      binance_used_txs: {
        Row: {
          created_at: string
          tx_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          tx_id: string
        }
        Update: {
          created_at?: string
          tx_id?: string
        }
        Relationships: []
      }
      blockchain_gateways: {
        Row: {
          address: string
          checked_at: string | null
          created_at: string
          enabled: boolean
          message: string
          network: string
          updated_at: string
          verified: boolean
        }
        ComputedFields: never
        Insert: {
          address?: string
          checked_at?: string | null
          created_at?: string
          enabled?: boolean
          message?: string
          network: string
          updated_at?: string
          verified?: boolean
        }
        Update: {
          address?: string
          checked_at?: string | null
          created_at?: string
          enabled?: boolean
          message?: string
          network?: string
          updated_at?: string
          verified?: boolean
        }
        Relationships: []
      }
      blockchain_transfers: {
        Row: {
          amount: string
          confirmed: boolean
          created_at: string
          matched: boolean
          network: string
          occurred_at: string
          receiver: string
          sender: string
          txid: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: string
          confirmed?: boolean
          created_at?: string
          matched?: boolean
          network: string
          occurred_at: string
          receiver: string
          sender: string
          txid: string
          updated_at?: string
        }
        Update: {
          amount?: string
          confirmed?: boolean
          created_at?: string
          matched?: boolean
          network?: string
          occurred_at?: string
          receiver?: string
          sender?: string
          txid?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "blockchain_transfers_network_fkey"
            columns: ["network"]
            isOneToOne: false
            referencedRelation: "blockchain_gateways"
            referencedColumns: ["network"]
          },
        ]
      }
      bot_browser_payments: {
        Row: {
          created_at: string
          deposit_id: string | null
          expires_at: string
          gateway: string | null
          id: string
          snapshot: NonNullable<Json>
          status: string
          telegram_id: number
          token_hash: string
          total: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deposit_id?: string | null
          expires_at?: string
          gateway?: string | null
          id?: string
          snapshot: NonNullable<Json>
          status?: string
          telegram_id: number
          token_hash: string
          total: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          deposit_id?: string | null
          expires_at?: string
          gateway?: string | null
          id?: string
          snapshot?: NonNullable<Json>
          status?: string
          telegram_id?: number
          token_hash?: string
          total?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bot_browser_payments_deposit_id_fkey"
            columns: ["deposit_id"]
            isOneToOne: true
            referencedRelation: "binance_deposits"
            referencedColumns: ["id"]
          },
        ]
      }
      bot_direct_pay_links: {
        Row: {
          claimed_at: string | null
          created_at: string
          deposit_id: string | null
          expires_at: string
          id: string
          meta: NonNullable<Json>
          method: string | null
          telegram_id: number
          total: number
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          created_at?: string
          deposit_id?: string | null
          expires_at: string
          id?: string
          meta: NonNullable<Json>
          method?: string | null
          telegram_id: number
          total: number
        }
        Update: {
          claimed_at?: string | null
          created_at?: string
          deposit_id?: string | null
          expires_at?: string
          id?: string
          meta?: NonNullable<Json>
          method?: string | null
          telegram_id?: number
          total?: number
        }
        Relationships: []
      }
      bot_settings: {
        Row: {
          key: string
          updated_at: string
          value: string | null
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          value?: string | null
        }
        Update: {
          key?: string
          updated_at?: string
          value?: string | null
        }
        Relationships: []
      }
      bot_users: {
        Row: {
          balance: number
          contact_status: string
          contact_status_at: string | null
          created_at: string
          first_name: string | null
          is_banned: boolean
          last_name: string | null
          membership: string
          ref_code: string | null
          referral_count: number
          referral_earnings: number
          referred_by: number | null
          state: NonNullable<Json>
          telegram_id: number
          total_spent: number
          updated_at: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          balance?: number
          contact_status?: string
          contact_status_at?: string | null
          created_at?: string
          first_name?: string | null
          is_banned?: boolean
          last_name?: string | null
          membership?: string
          ref_code?: string | null
          referral_count?: number
          referral_earnings?: number
          referred_by?: number | null
          state?: NonNullable<Json>
          telegram_id: number
          total_spent?: number
          updated_at?: string
          username?: string | null
        }
        Update: {
          balance?: number
          contact_status?: string
          contact_status_at?: string | null
          created_at?: string
          first_name?: string | null
          is_banned?: boolean
          last_name?: string | null
          membership?: string
          ref_code?: string | null
          referral_count?: number
          referral_earnings?: number
          referred_by?: number | null
          state?: NonNullable<Json>
          telegram_id?: number
          total_spent?: number
          updated_at?: string
          username?: string | null
        }
        Relationships: []
      }
      bulk_discounts: {
        Row: {
          channel: string
          created_at: string
          id: string
          is_active: boolean
          name: string
          product_ids: string[]
          tiers: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          product_ids?: string[]
          tiers?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          channel?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          product_ids?: string[]
          tiers?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      categories: {
        Row: {
          channel: string
          created_at: string
          emoji: string | null
          id: string
          image_url: string | null
          is_active: boolean
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          channel?: string
          created_at?: string
          emoji?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          name: string
          sort_order?: number
        }
        Update: {
          channel?: string
          created_at?: string
          emoji?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      chain_fingerprints: {
        Row: {
          address: string
          base_amount: number
          code: number
          created_at: string
          deposit_id: string | null
          expires_at: string
          fee_cap: number
          id: string
          matched_at: string | null
          matched_txid: string | null
          network: string
          order_id: string | null
          payable_amount: number
          received_amount: number | null
          settled_at: string | null
          status: string
          target: string
          telegram_id: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address: string
          base_amount: number
          code: number
          created_at?: string
          deposit_id?: string | null
          expires_at: string
          fee_cap: number
          id?: string
          matched_at?: string | null
          matched_txid?: string | null
          network: string
          order_id?: string | null
          payable_amount: number
          received_amount?: number | null
          settled_at?: string | null
          status?: string
          target: string
          telegram_id?: number
          updated_at?: string
        }
        Update: {
          address?: string
          base_amount?: number
          code?: number
          created_at?: string
          deposit_id?: string | null
          expires_at?: string
          fee_cap?: number
          id?: string
          matched_at?: string | null
          matched_txid?: string | null
          network?: string
          order_id?: string | null
          payable_amount?: number
          received_amount?: number | null
          settled_at?: string | null
          status?: string
          target?: string
          telegram_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "chain_fingerprints_deposit_id_fkey"
            columns: ["deposit_id"]
            isOneToOne: false
            referencedRelation: "binance_deposits"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chain_fingerprints_network_fkey"
            columns: ["network"]
            isOneToOne: false
            referencedRelation: "blockchain_gateways"
            referencedColumns: ["network"]
          },
          {
            foreignKeyName: "chain_fingerprints_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      chain_incoming_transfers: {
        Row: {
          amount: number
          created_at: string
          fingerprint_id: string | null
          network: string
          occurred_at: string
          reason: string
          receiver: string
          resolution: string
          resolved_at: string | null
          resolved_by: string | null
          sender: string
          status: string
          txid: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          fingerprint_id?: string | null
          network: string
          occurred_at: string
          reason?: string
          receiver: string
          resolution?: string
          resolved_at?: string | null
          resolved_by?: string | null
          sender?: string
          status?: string
          txid: string
          updated_at?: string
        }
        Update: {
          amount?: number
          created_at?: string
          fingerprint_id?: string | null
          network?: string
          occurred_at?: string
          reason?: string
          receiver?: string
          resolution?: string
          resolved_at?: string | null
          resolved_by?: string | null
          sender?: string
          status?: string
          txid?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "chain_incoming_transfers_fingerprint_id_fkey"
            columns: ["fingerprint_id"]
            isOneToOne: false
            referencedRelation: "chain_fingerprints"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chain_incoming_transfers_network_fkey"
            columns: ["network"]
            isOneToOne: false
            referencedRelation: "blockchain_gateways"
            referencedColumns: ["network"]
          },
        ]
      }
      chain_scan_state: {
        Row: {
          network: string
          scan_cursor: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          network: string
          scan_cursor: number
          updated_at?: string
        }
        Update: {
          network?: string
          scan_cursor?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "chain_scan_state_network_fkey"
            columns: ["network"]
            isOneToOne: true
            referencedRelation: "blockchain_gateways"
            referencedColumns: ["network"]
          },
        ]
      }
      coupons: {
        Row: {
          amount_off: number
          code: string
          created_at: string
          expires_at: string | null
          id: string
          is_active: boolean
          max_uses: number
          percent: number
          used_count: number
        }
        ComputedFields: never
        Insert: {
          amount_off?: number
          code: string
          created_at?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          max_uses?: number
          percent?: number
          used_count?: number
        }
        Update: {
          amount_off?: number
          code?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          max_uses?: number
          percent?: number
          used_count?: number
        }
        Relationships: []
      }
      currency_rates: {
        Row: {
          code: string
          created_at: string
          is_active: boolean
          locale_tag: string
          name: string
          rate: number
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          is_active?: boolean
          locale_tag?: string
          name?: string
          rate?: number
          sort_order?: number
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          is_active?: boolean
          locale_tag?: string
          name?: string
          rate?: number
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      direct_pay_links: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          meta: NonNullable<Json>
          result: Json | null
          started_at: string | null
          started_method: string | null
          telegram_id: number
          total: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string
          id?: string
          meta: NonNullable<Json>
          result?: Json | null
          started_at?: string | null
          started_method?: string | null
          telegram_id: number
          total: number
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          meta?: NonNullable<Json>
          result?: Json | null
          started_at?: string | null
          started_method?: string | null
          telegram_id?: number
          total?: number
        }
        Relationships: []
      }
      hero_items: {
        Row: {
          accent: string
          created_at: string
          id: string
          image_url: string | null
          is_active: boolean
          name: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accent?: string
          created_at?: string
          id?: string
          image_url?: string | null
          is_active?: boolean
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          accent?: string
          created_at?: string
          id?: string
          image_url?: string | null
          is_active?: boolean
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      historical_payment_txid_blocks: {
        Row: {
          created_at: string
          cutoff_at: string
          gateway: string
          reason: string
          transaction_key: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          cutoff_at: string
          gateway: string
          reason: string
          transaction_key: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          cutoff_at?: string
          gateway?: string
          reason?: string
          transaction_key?: string
          updated_at?: string
        }
        Relationships: []
      }
      live_update_events: {
        Row: {
          attempts: number
          created_at: string
          delivery_errors: NonNullable<Json>
          general_enabled: boolean
          general_sent: boolean
          id: string
          kind: string
          last_error: string | null
          live_sent: boolean
          next_attempt_at: string
          payload: NonNullable<Json>
          ref: string
          sent_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          delivery_errors?: NonNullable<Json>
          general_enabled?: boolean
          general_sent?: boolean
          id?: string
          kind: string
          last_error?: string | null
          live_sent?: boolean
          next_attempt_at?: string
          payload?: NonNullable<Json>
          ref: string
          sent_at?: string | null
          status?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          delivery_errors?: NonNullable<Json>
          general_enabled?: boolean
          general_sent?: boolean
          id?: string
          kind?: string
          last_error?: string | null
          live_sent?: boolean
          next_attempt_at?: string
          payload?: NonNullable<Json>
          ref?: string
          sent_at?: string | null
          status?: string
        }
        Relationships: []
      }
      orders: {
        Row: {
          coupon_code: string | null
          created_at: string
          customer_email: string | null
          customer_name: string | null
          delivered_content: string | null
          delivery_type: string
          discount: number
          external_ref: string | null
          id: string
          meta: NonNullable<Json>
          order_no: number
          payment_method: string | null
          product_id: string | null
          product_name: string
          quantity: number
          referral_credited: boolean
          referral_mode_at_completion: string | null
          reseller_id: string | null
          source: string
          status: string
          telegram_id: number
          total: number
          txid: string | null
          unit_price: number
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          coupon_code?: string | null
          created_at?: string
          customer_email?: string | null
          customer_name?: string | null
          delivered_content?: string | null
          delivery_type?: string
          discount?: number
          external_ref?: string | null
          id?: string
          meta?: NonNullable<Json>
          order_no?: number
          payment_method?: string | null
          product_id?: string | null
          product_name: string
          quantity?: number
          referral_credited?: boolean
          referral_mode_at_completion?: string | null
          reseller_id?: string | null
          source?: string
          status?: string
          telegram_id?: number
          total?: number
          txid?: string | null
          unit_price?: number
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          coupon_code?: string | null
          created_at?: string
          customer_email?: string | null
          customer_name?: string | null
          delivered_content?: string | null
          delivery_type?: string
          discount?: number
          external_ref?: string | null
          id?: string
          meta?: NonNullable<Json>
          order_no?: number
          payment_method?: string | null
          product_id?: string | null
          product_name?: string
          quantity?: number
          referral_credited?: boolean
          referral_mode_at_completion?: string | null
          reseller_id?: string | null
          source?: string
          status?: string
          telegram_id?: number
          total?: number
          txid?: string | null
          unit_price?: number
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_reseller_id_fkey"
            columns: ["reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_manual_reconciliations: {
        Row: {
          admin_id: string
          amount: number
          created_at: string
          deposit_id: string
          gateway: string
          reason: string
          telegram_id: number
          transaction_keys: string[]
          txid: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_id: string
          amount: number
          created_at?: string
          deposit_id: string
          gateway: string
          reason: string
          telegram_id: number
          transaction_keys: string[]
          txid: string
          updated_at?: string
        }
        Update: {
          admin_id?: string
          amount?: number
          created_at?: string
          deposit_id?: string
          gateway?: string
          reason?: string
          telegram_id?: number
          transaction_keys?: string[]
          txid?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_manual_reconciliations_deposit_id_fkey"
            columns: ["deposit_id"]
            isOneToOne: true
            referencedRelation: "binance_deposits"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_requests: {
        Row: {
          admin_note: string | null
          amount: number
          created_at: string
          id: string
          method: string
          sender_info: string | null
          status: string
          telegram_id: number
          txid: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          amount?: number
          created_at?: string
          id?: string
          method: string
          sender_info?: string | null
          status?: string
          telegram_id: number
          txid?: string | null
          updated_at?: string
        }
        Update: {
          admin_note?: string | null
          amount?: number
          created_at?: string
          id?: string
          method?: string
          sender_info?: string | null
          status?: string
          telegram_id?: number
          txid?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      product_categories: {
        Row: {
          category_id: string
          created_at: string
          product_id: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          created_at?: string
          product_id: string
        }
        Update: {
          category_id?: string
          created_at?: string
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_categories_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_categories_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_slugs: {
        Row: {
          created_at: string
          is_current: boolean
          product_id: string
          slug: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          is_current?: boolean
          product_id: string
          slug: string
        }
        Update: {
          created_at?: string
          is_current?: boolean
          product_id?: string
          slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_slugs_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          api_price: number | null
          badge: string | null
          bot_media_url: string | null
          category_id: string | null
          cost_price: number | null
          created_at: string
          customer_alerts_enabled: boolean
          customer_input_fields: NonNullable<Json>
          delivery_time: string | null
          delivery_type: string
          description: string | null
          details: NonNullable<Json>
          emoji: string | null
          featured_rank: number
          flash_discount: number | null
          flash_ends_at: string | null
          flash_regular_price: number | null
          flash_saved_old_price: number | null
          id: string
          image_url: string | null
          important_note: string | null
          is_active: boolean
          manual_note: string | null
          manual_stock_limited: boolean
          name: string
          old_price: number | null
          owner_reseller_id: string | null
          preorder_enabled: boolean
          preorder_percent: number
          price: number
          quick_guide: string | null
          sort_order: number
          supplier_external_id: string | null
          supplier_id: string | null
          supplier_stock: number
          telegram_custom_emoji_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          api_price?: number | null
          badge?: string | null
          bot_media_url?: string | null
          category_id?: string | null
          cost_price?: number | null
          created_at?: string
          customer_alerts_enabled?: boolean
          customer_input_fields?: NonNullable<Json>
          delivery_time?: string | null
          delivery_type?: string
          description?: string | null
          details?: NonNullable<Json>
          emoji?: string | null
          featured_rank?: number
          flash_discount?: number | null
          flash_ends_at?: string | null
          flash_regular_price?: number | null
          flash_saved_old_price?: number | null
          id?: string
          image_url?: string | null
          important_note?: string | null
          is_active?: boolean
          manual_note?: string | null
          manual_stock_limited?: boolean
          name: string
          old_price?: number | null
          owner_reseller_id?: string | null
          preorder_enabled?: boolean
          preorder_percent?: number
          price?: number
          quick_guide?: string | null
          sort_order?: number
          supplier_external_id?: string | null
          supplier_id?: string | null
          supplier_stock?: number
          telegram_custom_emoji_id?: string | null
          updated_at?: string
        }
        Update: {
          api_price?: number | null
          badge?: string | null
          bot_media_url?: string | null
          category_id?: string | null
          cost_price?: number | null
          created_at?: string
          customer_alerts_enabled?: boolean
          customer_input_fields?: NonNullable<Json>
          delivery_time?: string | null
          delivery_type?: string
          description?: string | null
          details?: NonNullable<Json>
          emoji?: string | null
          featured_rank?: number
          flash_discount?: number | null
          flash_ends_at?: string | null
          flash_regular_price?: number | null
          flash_saved_old_price?: number | null
          id?: string
          image_url?: string | null
          important_note?: string | null
          is_active?: boolean
          manual_note?: string | null
          manual_stock_limited?: boolean
          name?: string
          old_price?: number | null
          owner_reseller_id?: string | null
          preorder_enabled?: boolean
          preorder_percent?: number
          price?: number
          quick_guide?: string | null
          sort_order?: number
          supplier_external_id?: string | null
          supplier_id?: string | null
          supplier_stock?: number
          telegram_custom_emoji_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_owner_reseller_id_fkey"
            columns: ["owner_reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          full_name: string
          id: string
          is_banned: boolean
          ref_code: string | null
          referral_count: number
          referral_earnings: number
          referred_by: string | null
          telegram_id: number | null
          updated_at: string
          wallet_balance: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string
          id: string
          is_banned?: boolean
          ref_code?: string | null
          referral_count?: number
          referral_earnings?: number
          referred_by?: string | null
          telegram_id?: number | null
          updated_at?: string
          wallet_balance?: number
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string
          id?: string
          is_banned?: boolean
          ref_code?: string | null
          referral_count?: number
          referral_earnings?: number
          referred_by?: string | null
          telegram_id?: number | null
          updated_at?: string
          wallet_balance?: number
        }
        Relationships: []
      }
      redeem_codes: {
        Row: {
          amount: number
          code: string
          created_at: string
          id: string
          is_active: boolean
          used_at: string | null
          used_by: number | null
        }
        ComputedFields: never
        Insert: {
          amount?: number
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          used_at?: string | null
          used_by?: number | null
        }
        Update: {
          amount?: number
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          used_at?: string | null
          used_by?: number | null
        }
        Relationships: []
      }
      referral_commissions: {
        Row: {
          admin_profit: number | null
          amount: number
          buyer_telegram_id: number | null
          buyer_user_id: string | null
          channel: string
          created_at: string
          id: string
          order_id: string | null
          order_no: number | null
          percent: number
          product_name: string | null
          reason: string | null
          referrer_telegram_id: number | null
          referrer_user_id: string | null
          reversed_amount: number
          reversed_at: string | null
          status: string
          wallet_amount: number | null
        }
        ComputedFields: never
        Insert: {
          admin_profit?: number | null
          amount?: number
          buyer_telegram_id?: number | null
          buyer_user_id?: string | null
          channel?: string
          created_at?: string
          id?: string
          order_id?: string | null
          order_no?: number | null
          percent?: number
          product_name?: string | null
          reason?: string | null
          referrer_telegram_id?: number | null
          referrer_user_id?: string | null
          reversed_amount?: number
          reversed_at?: string | null
          status?: string
          wallet_amount?: number | null
        }
        Update: {
          admin_profit?: number | null
          amount?: number
          buyer_telegram_id?: number | null
          buyer_user_id?: string | null
          channel?: string
          created_at?: string
          id?: string
          order_id?: string | null
          order_no?: number | null
          percent?: number
          product_name?: string | null
          reason?: string | null
          referrer_telegram_id?: number | null
          referrer_user_id?: string | null
          reversed_amount?: number
          reversed_at?: string | null
          status?: string
          wallet_amount?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "referral_commissions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_credit_events: {
        Row: {
          awarded_on: string | null
          created_at: string
          credits: number
          id: string
          invitee_telegram_id: number
          inviter_telegram_id: number
          status: string
        }
        ComputedFields: never
        Insert: {
          awarded_on?: string | null
          created_at?: string
          credits?: number
          id?: string
          invitee_telegram_id: number
          inviter_telegram_id: number
          status?: string
        }
        Update: {
          awarded_on?: string | null
          created_at?: string
          credits?: number
          id?: string
          invitee_telegram_id?: number
          inviter_telegram_id?: number
          status?: string
        }
        Relationships: []
      }
      referral_credit_purchases: {
        Row: {
          created_at: string
          credits: number
          id: string
          name: string
          telegram_id: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credits?: number
          id?: string
          name: string
          telegram_id: number
        }
        Update: {
          created_at?: string
          credits?: number
          id?: string
          name?: string
          telegram_id?: number
        }
        Relationships: []
      }
      referral_credits: {
        Row: {
          created_at: string
          earned: number
          spent: number
          telegram_id: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          earned?: number
          spent?: number
          telegram_id: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          earned?: number
          spent?: number
          telegram_id?: number
          updated_at?: string
        }
        Relationships: []
      }
      referral_product_rewards: {
        Row: {
          created_at: string
          credits: number
          id: string
          is_active: boolean
          product_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credits: number
          id?: string
          is_active?: boolean
          product_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          credits?: number
          id?: string
          is_active?: boolean
          product_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_product_rewards_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_reward_deliveries: {
        Row: {
          attempts: number
          claim_token: string | null
          content: string
          created_at: string
          delivered_at: string | null
          lease_until: string | null
          next_attempt_at: string
          request_id: string
          stock_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claim_token?: string | null
          content: string
          created_at?: string
          delivered_at?: string | null
          lease_until?: string | null
          next_attempt_at?: string
          request_id: string
          stock_id: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          claim_token?: string | null
          content?: string
          created_at?: string
          delivered_at?: string | null
          lease_until?: string | null
          next_attempt_at?: string
          request_id?: string
          stock_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_reward_deliveries_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: true
            referencedRelation: "referral_reward_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_reward_requests: {
        Row: {
          created_at: string
          credits: number
          id: string
          product_id: string
          product_name: string
          reviewed_at: string | null
          reviewed_by: string | null
          reward_id: string
          status: string
          telegram_id: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credits: number
          id?: string
          product_id: string
          product_name: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          reward_id: string
          status?: string
          telegram_id: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          credits?: number
          id?: string
          product_id?: string
          product_name?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          reward_id?: string
          status?: string
          telegram_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_reward_requests_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_reward_requests_reward_id_fkey"
            columns: ["reward_id"]
            isOneToOne: false
            referencedRelation: "referral_product_rewards"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_applications: {
        Row: {
          admin_note: string | null
          approved_at: string | null
          channel: string
          created_at: string
          email: string
          id: string
          invite_token: string | null
          message: string | null
          monthly_volume: string | null
          name: string
          reseller_id: string | null
          status: string
          telegram: string | null
          updated_at: string
          website: string | null
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          approved_at?: string | null
          channel?: string
          created_at?: string
          email: string
          id?: string
          invite_token?: string | null
          message?: string | null
          monthly_volume?: string | null
          name: string
          reseller_id?: string | null
          status?: string
          telegram?: string | null
          updated_at?: string
          website?: string | null
        }
        Update: {
          admin_note?: string | null
          approved_at?: string | null
          channel?: string
          created_at?: string
          email?: string
          id?: string
          invite_token?: string | null
          message?: string | null
          monthly_volume?: string | null
          name?: string
          reseller_id?: string | null
          status?: string
          telegram?: string | null
          updated_at?: string
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reseller_applications_reseller_id_fkey"
            columns: ["reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_product_prices: {
        Row: {
          created_at: string
          id: string
          min_qty: number
          price: number
          product_id: string
          reseller_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          min_qty?: number
          price?: number
          product_id: string
          reseller_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          min_qty?: number
          price?: number
          product_id?: string
          reseller_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reseller_product_prices_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reseller_product_prices_reseller_id_fkey"
            columns: ["reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_topups: {
        Row: {
          admin_note: string | null
          amount: number
          created_at: string
          id: string
          method: string
          reseller_id: string
          sender_info: string | null
          status: string
          txid: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          amount?: number
          created_at?: string
          id?: string
          method?: string
          reseller_id: string
          sender_info?: string | null
          status?: string
          txid?: string | null
          updated_at?: string
        }
        Update: {
          admin_note?: string | null
          amount?: number
          created_at?: string
          id?: string
          method?: string
          reseller_id?: string
          sender_info?: string | null
          status?: string
          txid?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reseller_topups_reseller_id_fkey"
            columns: ["reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_transactions: {
        Row: {
          amount: number
          balance_after: number
          created_at: string
          id: string
          note: string | null
          reference: string | null
          reseller_id: string
          type: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          balance_after?: number
          created_at?: string
          id?: string
          note?: string | null
          reference?: string | null
          reseller_id: string
          type?: string
        }
        Update: {
          amount?: number
          balance_after?: number
          created_at?: string
          id?: string
          note?: string | null
          reference?: string | null
          reseller_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "reseller_transactions_reseller_id_fkey"
            columns: ["reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
        ]
      }
      resellers: {
        Row: {
          account_no: number | null
          allow_bot: boolean
          allow_website: boolean
          api_key: string
          balance: number
          bot_username: string | null
          created_at: string
          discount_percent: number
          email: string | null
          id: string
          is_active: boolean
          last_used_at: string | null
          low_bal_alert: number
          markup_percent: number
          name: string
          notes: string | null
          site_name: string | null
          site_url: string | null
          support_contact: string | null
          telegram_id: number | null
          updated_at: string
          user_id: string | null
          webhook_events: string
          webhook_last_at: string | null
          webhook_last_status: string | null
          webhook_secret: string | null
          webhook_url: string | null
        }
        ComputedFields: never
        Insert: {
          account_no?: number | null
          allow_bot?: boolean
          allow_website?: boolean
          api_key: string
          balance?: number
          bot_username?: string | null
          created_at?: string
          discount_percent?: number
          email?: string | null
          id?: string
          is_active?: boolean
          last_used_at?: string | null
          low_bal_alert?: number
          markup_percent?: number
          name: string
          notes?: string | null
          site_name?: string | null
          site_url?: string | null
          support_contact?: string | null
          telegram_id?: number | null
          updated_at?: string
          user_id?: string | null
          webhook_events?: string
          webhook_last_at?: string | null
          webhook_last_status?: string | null
          webhook_secret?: string | null
          webhook_url?: string | null
        }
        Update: {
          account_no?: number | null
          allow_bot?: boolean
          allow_website?: boolean
          api_key?: string
          balance?: number
          bot_username?: string | null
          created_at?: string
          discount_percent?: number
          email?: string | null
          id?: string
          is_active?: boolean
          last_used_at?: string | null
          low_bal_alert?: number
          markup_percent?: number
          name?: string
          notes?: string | null
          site_name?: string | null
          site_url?: string | null
          support_contact?: string | null
          telegram_id?: number | null
          updated_at?: string
          user_id?: string | null
          webhook_events?: string
          webhook_last_at?: string | null
          webhook_last_status?: string | null
          webhook_secret?: string | null
          webhook_url?: string | null
        }
        Relationships: []
      }
      stock_alerts: {
        Row: {
          created_at: string
          id: string
          notified_at: string | null
          product_id: string
          telegram_id: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          notified_at?: string | null
          product_id: string
          telegram_id: number
        }
        Update: {
          created_at?: string
          id?: string
          notified_at?: string | null
          product_id?: string
          telegram_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "stock_alerts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_counters: {
        Row: {
          available: number
          product_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          available?: number
          product_id: string
          updated_at?: string
        }
        Update: {
          available?: number
          product_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_counters_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_items: {
        Row: {
          content: string
          created_at: string
          id: string
          is_sold: boolean
          product_id: string
          sold_at: string | null
          sold_to: number | null
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          is_sold?: boolean
          product_id: string
          sold_at?: string | null
          sold_to?: number | null
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          is_sold?: boolean
          product_id?: string
          sold_at?: string | null
          sold_to?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_notification_dispatch: {
        Row: {
          created_at: string
          id: boolean
          next_claim_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: boolean
          next_claim_at?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: boolean
          next_claim_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      stock_notification_events: {
        Row: {
          added_qty: number
          attempts: number
          audience_message: Json | null
          channel_sent: boolean
          claimed_at: string | null
          created_at: string
          delivered_at: string | null
          dm_cursor: number
          event_key: string
          id: string
          kind: string
          last_error: string | null
          new_price: number | null
          next_attempt_at: string
          old_price: number | null
          product_id: string | null
          product_snapshot: Json | null
          source: string
          status: string
          stock: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          added_qty?: number
          attempts?: number
          audience_message?: Json | null
          channel_sent?: boolean
          claimed_at?: string | null
          created_at?: string
          delivered_at?: string | null
          dm_cursor?: number
          event_key: string
          id?: string
          kind: string
          last_error?: string | null
          new_price?: number | null
          next_attempt_at?: string
          old_price?: number | null
          product_id?: string | null
          product_snapshot?: Json | null
          source: string
          status?: string
          stock?: number
          updated_at?: string
        }
        Update: {
          added_qty?: number
          attempts?: number
          audience_message?: Json | null
          channel_sent?: boolean
          claimed_at?: string | null
          created_at?: string
          delivered_at?: string | null
          dm_cursor?: number
          event_key?: string
          id?: string
          kind?: string
          last_error?: string | null
          new_price?: number | null
          next_attempt_at?: string
          old_price?: number | null
          product_id?: string | null
          product_snapshot?: Json | null
          source?: string
          status?: string
          stock?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_notification_events_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_notification_recipients: {
        Row: {
          attempts: number
          claimed_at: string | null
          created_at: string
          event_id: string
          last_error: string | null
          next_attempt_at: string
          status: string
          telegram_id: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          event_id: string
          last_error?: string | null
          next_attempt_at?: string
          status?: string
          telegram_id: number
          updated_at?: string
        }
        Update: {
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          event_id?: string
          last_error?: string | null
          next_attempt_at?: string
          status?: string
          telegram_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_notification_recipients_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "stock_notification_events"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_buy_batches: {
        Row: {
          buy_order_id: string
          created_at: string
          id: string
          items: NonNullable<Json>
          message: string
          quantity: number
          status: string
          supplier_order_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          buy_order_id: string
          created_at?: string
          id?: string
          items?: NonNullable<Json>
          message?: string
          quantity: number
          status?: string
          supplier_order_id?: string | null
          updated_at?: string
        }
        Update: {
          buy_order_id?: string
          created_at?: string
          id?: string
          items?: NonNullable<Json>
          message?: string
          quantity?: number
          status?: string
          supplier_order_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_buy_batches_buy_order_id_fkey"
            columns: ["buy_order_id"]
            isOneToOne: false
            referencedRelation: "supplier_buy_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_buy_orders: {
        Row: {
          acquired: number
          admin_id: string
          created_at: string
          customer_inputs: Json | null
          external_id: string
          id: string
          last_checked_at: string | null
          last_choices_checked: number[]
          last_stock: number | null
          message: string
          product_name: string
          quantity_choices: number[] | null
          status: string
          stock_checks: number
          supplier_id: string
          supplier_product_id: string
          target: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          acquired?: number
          admin_id: string
          created_at?: string
          customer_inputs?: Json | null
          external_id: string
          id?: string
          last_checked_at?: string | null
          last_choices_checked?: number[]
          last_stock?: number | null
          message?: string
          product_name: string
          quantity_choices?: number[] | null
          status?: string
          stock_checks?: number
          supplier_id: string
          supplier_product_id: string
          target: number
          updated_at?: string
        }
        Update: {
          acquired?: number
          admin_id?: string
          created_at?: string
          customer_inputs?: Json | null
          external_id?: string
          id?: string
          last_checked_at?: string | null
          last_choices_checked?: number[]
          last_stock?: number | null
          message?: string
          product_name?: string
          quantity_choices?: number[] | null
          status?: string
          stock_checks?: number
          supplier_id?: string
          supplier_product_id?: string
          target?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_buy_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_buy_orders_supplier_product_id_fkey"
            columns: ["supplier_product_id"]
            isOneToOne: false
            referencedRelation: "supplier_products"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_products: {
        Row: {
          cost_price: number
          created_at: string
          currency: string
          description: string | null
          external_id: string
          id: string
          is_listed: boolean
          last_synced_at: string
          markup_fixed: number | null
          markup_percent: number | null
          min_qty: number
          name: string
          override_cost_base: number | null
          price_override: number | null
          product_id: string | null
          raw: Json | null
          stock: number
          supplier_id: string
        }
        ComputedFields: never
        Insert: {
          cost_price?: number
          created_at?: string
          currency?: string
          description?: string | null
          external_id: string
          id?: string
          is_listed?: boolean
          last_synced_at?: string
          markup_fixed?: number | null
          markup_percent?: number | null
          min_qty?: number
          name: string
          override_cost_base?: number | null
          price_override?: number | null
          product_id?: string | null
          raw?: Json | null
          stock?: number
          supplier_id: string
        }
        Update: {
          cost_price?: number
          created_at?: string
          currency?: string
          description?: string | null
          external_id?: string
          id?: string
          is_listed?: boolean
          last_synced_at?: string
          markup_fixed?: number | null
          markup_percent?: number | null
          min_qty?: number
          name?: string
          override_cost_base?: number | null
          price_override?: number | null
          product_id?: string | null
          raw?: Json | null
          stock?: number
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_products_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_products_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_review_queue: {
        Row: {
          cost_price: number
          created_at: string
          decided_at: string | null
          external_id: string
          id: string
          name: string
          price: number
          product_id: string | null
          reason: string
          snapshot: NonNullable<Json>
          status: string
          stock: number
          supplier_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cost_price?: number
          created_at?: string
          decided_at?: string | null
          external_id: string
          id?: string
          name?: string
          price?: number
          product_id?: string | null
          reason?: string
          snapshot?: NonNullable<Json>
          status?: string
          stock?: number
          supplier_id?: string | null
          updated_at?: string
        }
        Update: {
          cost_price?: number
          created_at?: string
          decided_at?: string | null
          external_id?: string
          id?: string
          name?: string
          price?: number
          product_id?: string | null
          reason?: string
          snapshot?: NonNullable<Json>
          status?: string
          stock?: number
          supplier_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_review_queue_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_review_queue_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_sync_runs: {
        Row: {
          changed: number
          checked: number
          created_at: string
          duration_ms: number
          error: string | null
          finished_at: string
          id: string
          ok: boolean
          source: string
          started_at: string
          supplier_id: string | null
        }
        ComputedFields: never
        Insert: {
          changed?: number
          checked?: number
          created_at?: string
          duration_ms?: number
          error?: string | null
          finished_at?: string
          id?: string
          ok?: boolean
          source?: string
          started_at?: string
          supplier_id?: string | null
        }
        Update: {
          changed?: number
          checked?: number
          created_at?: string
          duration_ms?: number
          error?: string | null
          finished_at?: string
          id?: string
          ok?: boolean
          source?: string
          started_at?: string
          supplier_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "supplier_sync_runs_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          api_key: string | null
          base_url: string
          cost_conversion_rate: number | null
          created_at: string
          id: string
          is_enabled: boolean
          key: string
          last_status: string | null
          last_synced_at: string | null
          markup_fixed: number
          markup_percent: number
          name: string
        }
        ComputedFields: never
        Insert: {
          api_key?: string | null
          base_url: string
          cost_conversion_rate?: number | null
          created_at?: string
          id?: string
          is_enabled?: boolean
          key: string
          last_status?: string | null
          last_synced_at?: string | null
          markup_fixed?: number
          markup_percent?: number
          name: string
        }
        Update: {
          api_key?: string | null
          base_url?: string
          cost_conversion_rate?: number | null
          created_at?: string
          id?: string
          is_enabled?: boolean
          key?: string
          last_status?: string | null
          last_synced_at?: string | null
          markup_fixed?: number
          markup_percent?: number
          name?: string
        }
        Relationships: []
      }
      support_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          sender: string
          sender_name: string | null
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          sender?: string
          sender_name?: string | null
          ticket_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          sender?: string
          sender_name?: string | null
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          created_at: string
          id: string
          last_message: string | null
          status: string
          subject: string
          telegram_id: number | null
          ticket_no: number
          unread_admin: number
          unread_user: number
          updated_at: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_message?: string | null
          status?: string
          subject?: string
          telegram_id?: number | null
          ticket_no?: number
          unread_admin?: number
          unread_user?: number
          updated_at?: string
          username?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          last_message?: string | null
          status?: string
          subject?: string
          telegram_id?: number | null
          ticket_no?: number
          unread_admin?: number
          unread_user?: number
          updated_at?: string
          username?: string | null
        }
        Relationships: []
      }
      transactions: {
        Row: {
          amount: number
          created_at: string
          id: string
          method: string | null
          note: string | null
          reference: string | null
          status: string
          telegram_id: number
          type: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          created_at?: string
          id?: string
          method?: string | null
          note?: string | null
          reference?: string | null
          status?: string
          telegram_id: number
          type: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          method?: string | null
          note?: string | null
          reference?: string | null
          status?: string
          telegram_id?: number
          type?: string
        }
        Relationships: []
      }
      user_product_prices: {
        Row: {
          created_at: string
          id: string
          min_qty: number
          price: number
          product_id: string
          telegram_id: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          min_qty?: number
          price: number
          product_id: string
          telegram_id: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          min_qty?: number
          price?: number
          product_id?: string
          telegram_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_product_prices_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      vendor_applications: {
        Row: {
          admin_note: string
          applicant_name: string
          contact_note: string
          created_at: string
          id: string
          kind: string
          mode: string
          products: NonNullable<Json>
          request_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          telegram_id: number
          updated_at: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          admin_note?: string
          applicant_name: string
          contact_note?: string
          created_at?: string
          id?: string
          kind?: string
          mode: string
          products: NonNullable<Json>
          request_id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          telegram_id: number
          updated_at?: string
          username?: string | null
        }
        Update: {
          admin_note?: string
          applicant_name?: string
          contact_note?: string
          created_at?: string
          id?: string
          kind?: string
          mode?: string
          products?: NonNullable<Json>
          request_id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          telegram_id?: number
          updated_at?: string
          username?: string | null
        }
        Relationships: []
      }
      visibility_alerts: {
        Row: {
          created_at: string
          detail: string | null
          id: string
          product_id: string | null
          product_name: string
          resolved: boolean
          surface: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: string | null
          id?: string
          product_id?: string | null
          product_name?: string
          resolved?: boolean
          surface?: string
        }
        Update: {
          created_at?: string
          detail?: string | null
          id?: string
          product_id?: string | null
          product_name?: string
          resolved?: boolean
          surface?: string
        }
        Relationships: [
          {
            foreignKeyName: "visibility_alerts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_transactions: {
        Row: {
          amount: number
          balance_after: number
          created_at: string
          id: string
          note: string | null
          reference: string | null
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance_after?: number
          created_at?: string
          id?: string
          note?: string | null
          reference?: string | null
          type?: string
          user_id: string
        }
        Update: {
          amount?: number
          balance_after?: number
          created_at?: string
          id?: string
          note?: string | null
          reference?: string | null
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      web_link_codes: {
        Row: {
          code: string
          created_at: string
          expires_at: string
          used_at: string | null
          used_by: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          expires_at?: string
          used_at?: string | null
          used_by?: number | null
          user_id: string
        }
        Update: {
          code?: string
          created_at?: string
          expires_at?: string
          used_at?: string | null
          used_by?: number | null
          user_id?: string
        }
        Relationships: []
      }
      web_login_codes: {
        Row: {
          claimed_at: string | null
          code: string
          confirmed_at: string | null
          created_at: string
          expires_at: string
          secret_hash: string
          telegram_id: number | null
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          code: string
          confirmed_at?: string | null
          created_at?: string
          expires_at?: string
          secret_hash: string
          telegram_id?: number | null
        }
        Update: {
          claimed_at?: string | null
          code?: string
          confirmed_at?: string | null
          created_at?: string
          expires_at?: string
          secret_hash?: string
          telegram_id?: number | null
        }
        Relationships: []
      }
      website_order_deliveries: {
        Row: {
          attempts: number
          claim_token: string | null
          claimed_at: string | null
          created_at: string
          next_attempt_at: string
          order_id: string
          status: string
          summary_sent: boolean
          telegram_id: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claim_token?: string | null
          claimed_at?: string | null
          created_at?: string
          next_attempt_at?: string
          order_id: string
          status?: string
          summary_sent?: boolean
          telegram_id: number
          updated_at?: string
        }
        Update: {
          attempts?: number
          claim_token?: string | null
          claimed_at?: string | null
          created_at?: string
          next_attempt_at?: string
          order_id?: string
          status?: string
          summary_sent?: boolean
          telegram_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "website_order_deliveries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      public_products: {
        Row: {
          badge: string | null
          category_id: string | null
          created_at: string | null
          delivery_time: string | null
          delivery_type: string | null
          description: string | null
          details: Json | null
          emoji: string | null
          featured_rank: number | null
          flash_ends_at: string | null
          id: string | null
          image_url: string | null
          important_note: string | null
          instant: boolean | null
          is_active: boolean | null
          manual_stock_limited: boolean | null
          name: string | null
          old_price: number | null
          price: number | null
          quick_guide: string | null
          sort_order: number | null
          stock: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      active_stock_notification_claims: {
        Args: { _event_ids: string[]; _telegram_ids: number[] }
        Returns: {
          event_id: string
          telegram_id: number
        }[]
      }
      admin_alert_queue: { Args: { _offset?: number }; Returns: Json }
      admin_bot_user_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_cancel_pending_alerts: {
        Args: { _event_id?: string }
        Returns: Json
      }
      admin_delete_exported_stock: {
        Args: { _admin_user_id: string; _export_id: string }
        Returns: Json
      }
      admin_export_unsold_stock: {
        Args: { _admin_user_id: string; _product_id: string; _quantity: number }
        Returns: Json
      }
      admin_find_order_ids: { Args: { _code: string }; Returns: string[] }
      apply_supplier_snapshot: {
        Args: {
          _fetched_at: string
          _product_updates: Json
          _rows: Json
          _status?: string
          _supplier_id: string
        }
        Returns: Json
      }
      bind_bot_browser_payment: {
        Args: { _deposit_id: string; _id: string }
        Returns: undefined
      }
      bot_user_admin_adjust: {
        Args: { _amount: number; _note?: string; _telegram_id: number }
        Returns: Json
      }
      bot_user_credit: {
        Args: {
          _amount: number
          _method?: string
          _note?: string
          _reference?: string
          _telegram_id: number
          _type?: string
        }
        Returns: Json
      }
      bot_user_debit: {
        Args: {
          _amount: number
          _method?: string
          _note?: string
          _reference?: string
          _telegram_id: number
        }
        Returns: Json
      }
      cancel_bot_browser_payment: {
        Args: { _id: string; _telegram_id: number }
        Returns: boolean
      }
      checkpoint_stock_notification_recipients: {
        Args: { _rows: Json }
        Returns: number
      }
      claim_referral_deliveries: {
        Args: Record<PropertyKey, never>
        Returns: Json[]
      }
      claim_stock_items: {
        Args: { _product_id: string; _qty: number; _sold_to?: number }
        Returns: {
          content: string
          created_at: string
          id: string
          is_sold: boolean
          product_id: string
          sold_at: string | null
          sold_to: number | null
        }[]
        SetofOptions: {
          from: "*"
          to: "stock_items"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_stock_notification: {
        Args: Record<PropertyKey, never>
        Returns: {
          added_qty: number
          attempts: number
          audience_message: Json | null
          channel_sent: boolean
          claimed_at: string | null
          created_at: string
          delivered_at: string | null
          dm_cursor: number
          event_key: string
          id: string
          kind: string
          last_error: string | null
          new_price: number | null
          next_attempt_at: string
          old_price: number | null
          product_id: string | null
          product_snapshot: Json | null
          source: string
          status: string
          stock: number
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "stock_notification_events"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_stock_notification_recipients: {
        Args: Record<PropertyKey, never>
        Returns: {
          event_id: string
          message: Json
          telegram_id: number
        }[]
      }
      claim_stock_notification_recipients_fast: {
        Args: Record<PropertyKey, never>
        Returns: {
          event_id: string
          message: Json
          telegram_id: number
        }[]
      }
      claim_supplier_buy_batch: {
        Args: { p_order: string; p_qty: number }
        Returns: string
      }
      claim_web_login_code: {
        Args: { _code: string; _secret_hash: string }
        Returns: number
      }
      claim_website_fulfillment: { Args: { _order_id: string }; Returns: Json }
      claim_website_order_delivery: {
        Args: { _order_id?: string }
        Returns: {
          attempts: number
          claim_token: string | null
          claimed_at: string | null
          created_at: string
          next_attempt_at: string
          order_id: string
          status: string
          summary_sent: boolean
          telegram_id: number
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "website_order_deliveries"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      cleanup_old_logs: { Args: Record<PropertyKey, never>; Returns: Json }
      confirm_web_login_code: {
        Args: { _code: string; _telegram_id: number }
        Returns: string
      }
      consume_web_link_code: {
        Args: { _code: string; _telegram_id: number }
        Returns: string
      }
      current_referral_mode: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      debit_reseller_order: { Args: { _order_id: string }; Returns: Json }
      enqueue_bot_broadcast: {
        Args: { _event_key: string; _message: Json }
        Returns: Json
      }
      enqueue_product_list: {
        Args: { _event_key: string; _groups: number[]; _message: Json }
        Returns: Json
      }
      enqueue_product_list_routed: {
        Args: {
          _event_key: string
          _groups: number[]
          _include_users: boolean
          _message: Json
        }
        Returns: Json
      }
      enqueue_stock_notification: {
        Args: {
          _added_qty?: number
          _event_key: string
          _kind: string
          _new_price?: number
          _old_price?: number
          _product_id: string
          _source: string
          _stock?: number
        }
        Returns: string
      }
      expire_bot_checkouts: { Args: { _cutoff: string }; Returns: number }
      expire_chain_fingerprints: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      expire_payment_attempts: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      find_tracking_orders: {
        Args: { _kind: string; _value: string }
        Returns: {
          created_at: string
          customer_email: string
          delivered_content: string
          order_code: string
          order_no: number
          product_name: string
          quantity: number
          status: string
          total: number
        }[]
      }
      finish_referral_delivery: {
        Args: { _request: string; _success: boolean; _token: string }
        Returns: boolean
      }
      finish_stock_notification: {
        Args: { _delivered: boolean; _error?: string; _id: string }
        Returns: undefined
      }
      finish_supplier_buy_batch: {
        Args: {
          p_batch: string
          p_items: Json
          p_message: string
          p_status: string
          p_supplier_order: string
        }
        Returns: undefined
      }
      finish_website_fulfillment: {
        Args: {
          _items: Json
          _order_id: string
          _reason?: string
          _token: string
        }
        Returns: Json
      }
      fulfill_charged_reseller_stock: {
        Args: { _order_id: string }
        Returns: Json
      }
      fulfill_paid_inhouse_order: { Args: { _order_id: string }; Returns: Json }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      issue_bot_browser_payment: {
        Args: {
          _hash: string
          _orders: Json
          _snapshot: Json
          _telegram_id: number
          _total: number
        }
        Returns: Json
      }
      live_update_enqueue: {
        Args: { _kind: string; _payload: Json; _ref: string }
        Returns: undefined
      }
      manual_payment_reserved: { Args: { _txid: string }; Returns: boolean }
      match_chain_transfer: {
        Args: { _network: string; _txid: string }
        Returns: Json
      }
      order_meta_merge: {
        Args: { p_order: string; p_patch: Json }
        Returns: undefined
      }
      payment_order_is_paid: { Args: { _meta: Json }; Returns: boolean }
      payment_reservation_key: {
        Args: { _kind: string; _tx: string }
        Returns: string
      }
      product_list_progress: { Args: { _admin_id: string }; Returns: Json }
      product_slugify: { Args: { _name: string }; Returns: string }
      product_units_sold: { Args: { _product_id: string }; Returns: number }
      profile_wallet_credit: {
        Args: {
          _amount: number
          _note?: string
          _reference?: string
          _type?: string
          _user_id: string
        }
        Returns: Json
      }
      purchase_website_wallet: {
        Args: {
          _expected_total: number
          _product_id: string
          _qty: number
          _request_id: string
          _user_id: string
        }
        Returns: Json
      }
      read_customer_orders: {
        Args: { _email: string; _user_id: string }
        Returns: {
          created_at: string
          delivered_content: string
          delivery_type: string
          order_no: number
          payment_method: string
          product_name: string
          quantity: number
          status: string
          total: number
          txid: string
          unit_price: number
        }[]
      }
      read_public_products: {
        Args: Record<PropertyKey, never>
        Returns: {
          badge: string
          category_id: string
          created_at: string
          delivery_time: string
          delivery_type: string
          description: string
          details: Json
          emoji: string
          featured_rank: number
          flash_ends_at: string
          id: string
          image_url: string
          important_note: string
          instant: boolean
          is_active: boolean
          manual_stock_limited: boolean
          name: string
          old_price: number
          price: number
          quick_guide: string
          sort_order: number
          stock: number
          updated_at: string
        }[]
      }
      reconcile_manual_deposit: {
        Args: {
          _admin_id: string
          _deposit_id: string
          _expected_txid: string
          _keys: string[]
          _reason: string
        }
        Returns: Json
      }
      record_blockchain_website_check: {
        Args: { _note: string; _order_id: string }
        Returns: undefined
      }
      record_bot_contact: {
        Args: { _observed_at: string; _status: string; _telegram_id: number }
        Returns: undefined
      }
      record_bybit_website_check: {
        Args: { _note: string; _order_id: string }
        Returns: undefined
      }
      record_eps_last_check: {
        Args: { _id: string; _reason: string; _target: string }
        Returns: undefined
      }
      record_supplier_buy_check: {
        Args: { p_choices: number[]; p_order: string; p_stock: number }
        Returns: boolean
      }
      redeem_code_claim: {
        Args: { _code: string; _telegram_id: number }
        Returns: Json
      }
      referral_award: { Args: { _order_id: string }; Returns: Json }
      referral_commission_history: {
        Args: { _page: number; _page_size?: number; _telegram_id: number }
        Returns: Json
      }
      referral_credit_award: {
        Args: {
          _cap: number
          _credits: number
          _invitee: number
          _inviter: number
        }
        Returns: number
      }
      referral_credit_flush: {
        Args: { _cap: number; _inviter: number }
        Returns: number
      }
      referral_credit_spend: {
        Args: { _credits: number; _name?: string; _tid: number }
        Returns: boolean
      }
      referral_reverse: { Args: { _order_id: string }; Returns: Json }
      referral_setting: {
        Args: { _fallback: string; _key: string }
        Returns: string
      }
      refund_failed_reseller_order: {
        Args: {
          _failure_code: string
          _order_id: string
          _supplier_error?: string
        }
        Returns: Json
      }
      release_stock_notification: { Args: { _id: string }; Returns: undefined }
      remove_special_price_notice: {
        Args: {
          _admin_id: string
          _expected_min_qty: number
          _expected_price: number
          _id: string
          _kind: string
          _message: Json
          _product_id: string
          _target: string
        }
        Returns: Json
      }
      request_referral_reward: {
        Args: { _reward: string; _tid: number }
        Returns: Json
      }
      reseller_adjust_balance: {
        Args: {
          _amount: number
          _note: string
          _reference: string
          _reseller_id: string
          _type: string
        }
        Returns: number
      }
      reserve_chain_fingerprint: {
        Args: {
          _address: string
          _base: number
          _deposit_id: string
          _expires_at: string
          _fee_cap: number
          _network: string
          _order_id: string
          _telegram_id: number
        }
        Returns: Json
      }
      reserve_closed_payment: {
        Args: { _cutoff: string; _kind: string; _tx: string }
        Returns: undefined
      }
      retry_latest_stock_notification: {
        Args: { _product_id: string }
        Returns: boolean
      }
      review_referral_reward: {
        Args: { _approve: boolean; _request: string }
        Returns: Json
      }
      review_vendor_application: {
        Args: {
          p_admin_id: string
          p_approve: boolean
          p_id: string
          p_note?: string
        }
        Returns: string
      }
      save_reseller_delivery: {
        Args: { _content?: string; _order_id: string; _supplier_error?: string }
        Returns: Json
      }
      save_special_price_notice: {
        Args: {
          _admin_id: string
          _kind: string
          _message: Json
          _min_qty: number
          _price: number
          _product_id: string
          _target: string
        }
        Returns: Json
      }
      set_manual_stock: {
        Args: { _pid: string; _qty: number }
        Returns: undefined
      }
      set_order_supplier_ref: {
        Args: { p_order: string; p_ref: string }
        Returns: undefined
      }
      settle_blockchain_bot: {
        Args: {
          _amount: number
          _deliverable?: boolean
          _deposit_id: string
          _txid: string
        }
        Returns: Json
      }
      settle_blockchain_website: {
        Args: { _amount: number; _order_id: string; _txid: string }
        Returns: Json
      }
      settle_bot_checkout: {
        Args: {
          _amount: number
          _deliverable: boolean
          _deposit_id: string
          _method: string
          _txid: string
        }
        Returns: Json
      }
      settle_bybit_bot: {
        Args: {
          _amount: number
          _deliverable?: boolean
          _deposit_id: string
          _txid: string
        }
        Returns: Json
      }
      settle_bybit_website: {
        Args: { _amount: number; _order_id: string; _txid: string }
        Returns: Json
      }
      settle_chain_fingerprint: {
        Args: { _deliverable?: boolean; _fingerprint_id: string }
        Returns: Json
      }
      settle_payment_wallet: {
        Args: {
          _amount: number
          _deposit_id: string
          _method: string
          _note: string
          _txid: string
        }
        Returns: Json
      }
      settle_stars_deposit: {
        Args: { _charge_id: string; _deposit_id: string; _stars: number }
        Returns: Json
      }
      settle_supplier_buy_batch: {
        Args: {
          p_batch: string
          p_items: Json
          p_message: string
          p_status: string
        }
        Returns: boolean
      }
      settle_verified_website_payment: {
        Args: {
          _amount: number
          _details?: Json
          _gateway: string
          _order_id: string
          _reference: string
          _secondary?: string
        }
        Returns: Json
      }
      stock_counter_bump: {
        Args: { _d: number; _pid: string }
        Returns: undefined
      }
      stock_counts: {
        Args: { _product_ids?: string[] }
        Returns: {
          available: number
          product_id: string
        }[]
      }
      submit_vendor_application: {
        Args: {
          p_contact_note: string
          p_kind: string
          p_mode: string
          p_products: Json
          p_request_id: string
          p_telegram_id: number
        }
        Returns: string
      }
      take_manual_stock: {
        Args: { _pid: string; _qty: number }
        Returns: boolean
      }
      track_bot_message: {
        Args: { _message_id: number; _telegram_id: number }
        Returns: undefined
      }
      update_stock_notification_progress: {
        Args: { _channel_sent?: boolean; _dm_cursor?: number; _id: string }
        Returns: undefined
      }
      wait_supplier_buy_batch: {
        Args: { p_batch: string; p_supplier_order: string }
        Returns: boolean
      }
      website_bulk_unit: {
        Args: { _product_id: string; _qty: number }
        Returns: number
      }
      website_fulfillment_candidates: {
        Args: { _limit?: number }
        Returns: {
          id: string
        }[]
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "moderator", "user"],
    },
  },
} as const
