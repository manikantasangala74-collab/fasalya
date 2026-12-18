import { supabase } from '../lib/supabase.ts'
import {
  type BulkInquiryInput,
  type BulkInquiryRecord,
  type BulkProcurementEligibilityResult,
  type ContactInquiryInput,
  type ContactInquiryRecord,
  createInquiryService,
  type WholesaleLotEligibilityResult,
} from './inquiryCore.ts'

export type {
  BulkInquiryInput,
  BulkInquiryRecord,
  BulkProcurementEligibilityResult,
  ContactInquiryInput,
  ContactInquiryRecord,
  WholesaleLotEligibilityResult,
}

export const inquiryService = createInquiryService(supabase)

export const submitBulkInquiry = (input: BulkInquiryInput) =>
  inquiryService.submitBulkInquiry(input)

export const fetchMyBulkInquiries = () => inquiryService.fetchMyBulkInquiries()

export const submitContactInquiry = (input: ContactInquiryInput) =>
  inquiryService.submitContactInquiry(input)
