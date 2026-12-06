import type { DrawerItem } from '@/src/core/tenant/types';

export const karenDrawer: DrawerItem[] = [
  { label: 'Home', route: 'home', icon: 'home-outline' },
  { label: 'Scheduler', route: 'scheduler', icon: 'list-outline' },
  { label: 'Bucket Logistics', route: 'bucket-logistics', icon: 'navigate-outline' },
  { label: 'Issuing',  route: 'issuing',  icon: 'send-outline' },
  { label: 'Sea Freight', route: 'sea-freight', icon: 'boat-outline' },
  { label: 'Sea Freight Grading', route: 'sea-freight-grading', icon: 'color-filter-outline' },
  { label: 'Packing',  route: 'packing',  icon: 'cube-outline' },
  { label: 'Box Labels', route: 'box-labels', icon: 'pricetags-outline' },
  { label: 'Bunch Handover', route: 'bunch-handover', icon: 'swap-horizontal-outline' },
  // Names swapped on purpose: the "staging" screen is what the packhouse calls Precooling,
  // and the "precooling" screen is Staging.
  { label: 'Staging', route: 'precooling', icon: 'layers-outline' },
  { label: 'Precooling', route: 'staging', icon: 'snow-outline' },
  // a sales farm's packed boxes to the main sales farm for dispatch (no Loading Plan)
  { label: 'Internal Box Transfer', route: 'box-transfer', icon: 'git-compare-outline' },
  { label: 'Loading',  route: 'loading',  icon: 'car-outline' },
  { label: 'Dispatch', route: 'dispatch', icon: 'paper-plane-outline' },
  { label: 'Delivery', route: 'delivery', icon: 'checkmark-done-outline' },
];
