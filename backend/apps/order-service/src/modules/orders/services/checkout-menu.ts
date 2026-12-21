import { Logger, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';

export interface CheckoutItemSelection {
  menu_item_id: string;
  quantity: number;
  selected_modifiers?: { group_id: string; choice_id: string }[];
}

export interface PricedCheckoutModifier {
  group_id: string;
  choice_id: string;
  group_name: string;
  choice_name: string;
  price: number;
}

export interface PricedCheckoutItem {
  menu_item_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  selected_modifiers: PricedCheckoutModifier[];
  category_id?: string;
  category_name?: string;
}

interface MenuOptionGroup {
  name: string;
  required: boolean;
  minChoices: number;
  maxChoices: number;
  choices: Map<string, { name: string; price: number }>;
}

const logger = new Logger('CheckoutMenu');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function unavailableMenu(restaurantId: string, reason: string): never {
  logger.error(`Dữ liệu thực đơn không hợp lệ cho nhà hàng ${restaurantId}: ${reason}`);
  throw new ServiceUnavailableException({
    errorCode: 'MENU_UNAVAILABLE',
    message: 'Chưa thể đọc thực đơn của nhà hàng. Vui lòng thử lại sau.',
  });
}

function invalidLine(
  errorCode: 'ITEM_UNAVAILABLE' | 'OPTION_UNAVAILABLE',
  item: CheckoutItemSelection,
  index: number,
  message: string,
): never {
  throw new UnprocessableEntityException({
    errorCode,
    message,
    errors: [{ item_index: index, menu_item_id: item.menu_item_id }],
  });
}

function readPrice(value: unknown, restaurantId: string, context: string): number {
  // PostgreSQL numeric values can be decimal strings, even for whole VND prices.
  const price = typeof value === 'string' && /^\d+(?:\.0+)?$/.test(value) ? Number(value) : value;
  if (!isNonNegativeInteger(price)) unavailableMenu(restaurantId, `Giá không hợp lệ tại ${context}`);
  return price;
}

function readOptionGroups(options: unknown, restaurantId: string, itemId: string): Map<string, MenuOptionGroup> {
  const groups = new Map<string, MenuOptionGroup>();
  if (options == null) return groups;
  if (!Array.isArray(options)) unavailableMenu(restaurantId, `Tùy chọn của món ${itemId} không phải danh sách`);

  for (const group of options) {
    if (!isRecord(group) || !isNonEmptyString(group.id) || !isNonEmptyString(group.name)
      || typeof group.required !== 'boolean' || !Array.isArray(group.choices) || groups.has(group.id)) {
      unavailableMenu(restaurantId, `Nhóm tùy chọn không hợp lệ cho món ${itemId}`);
    }

    const context = `${itemId}/${group.id}`;
    const min = group.min_choices === undefined ? 0 : group.min_choices;
    const max = group.max_choices === undefined ? group.choices.length : group.max_choices;
    if (!isNonNegativeInteger(min) || !isNonNegativeInteger(max)) {
      unavailableMenu(restaurantId, `Số lựa chọn không hợp lệ tại ${context}`);
    }
    const minChoices = group.required ? Math.max(1, min) : min;
    if (minChoices > max || minChoices > group.choices.length) {
      unavailableMenu(restaurantId, `Giới hạn lựa chọn không hợp lệ tại ${context}`);
    }

    const choices: MenuOptionGroup['choices'] = new Map();
    for (const choice of group.choices) {
      if (!isRecord(choice) || !isNonEmptyString(choice.id) || !isNonEmptyString(choice.name)
        || choices.has(choice.id)) {
        unavailableMenu(restaurantId, `Lựa chọn không hợp lệ tại ${context}`);
      }
      choices.set(choice.id, {
        name: choice.name,
        price: readPrice(choice.price, restaurantId, `${context}/${choice.id}`),
      });
    }
    groups.set(group.id, { name: group.name, required: group.required, minChoices, maxChoices: max, choices });
  }
  return groups;
}

function priceModifiers(
  item: CheckoutItemSelection,
  index: number,
  groups: Map<string, MenuOptionGroup>,
): PricedCheckoutModifier[] {
  const selected = item.selected_modifiers === undefined ? [] : item.selected_modifiers;
  if (!Array.isArray(selected)) invalidLine('OPTION_UNAVAILABLE', item, index, 'Danh sách tùy chọn không hợp lệ.');

  const selectedByGroup = new Map<string, Set<string>>();
  const priced = selected.map((modifier) => {
    if (!isRecord(modifier) || !isNonEmptyString(modifier.group_id) || !isNonEmptyString(modifier.choice_id)) {
      invalidLine('OPTION_UNAVAILABLE', item, index, 'Mã nhóm hoặc mã lựa chọn không hợp lệ.');
    }
    const { group_id, choice_id } = modifier;
    const group = groups.get(group_id);
    const choice = group?.choices.get(choice_id);
    if (!group || !choice) {
      invalidLine('OPTION_UNAVAILABLE', item, index, 'Tùy chọn đã chọn không còn trên thực đơn. Vui lòng chọn lại.');
    }
    const selectedChoices = selectedByGroup.get(group_id) ?? new Set<string>();
    if (selectedChoices.has(choice_id)) {
      invalidLine('OPTION_UNAVAILABLE', item, index, `Không thể chọn trùng một lựa chọn trong nhóm "${group.name}".`);
    }
    selectedChoices.add(choice_id);
    selectedByGroup.set(group_id, selectedChoices);
    return { group_id, choice_id, group_name: group.name, choice_name: choice.name, price: choice.price };
  });

  for (const [groupId, group] of groups) {
    const count = selectedByGroup.get(groupId)?.size ?? 0;
    if ((group.required || count > 0) && count < group.minChoices) {
      invalidLine('OPTION_UNAVAILABLE', item, index, `Vui lòng chọn ít nhất ${group.minChoices} lựa chọn trong nhóm "${group.name}".`);
    }
    if (count > group.maxChoices) {
      invalidLine('OPTION_UNAVAILABLE', item, index, `Chỉ được chọn tối đa ${group.maxChoices} lựa chọn trong nhóm "${group.name}".`);
    }
  }
  return priced;
}

export function priceCheckoutItems(
  restaurantId: string,
  items: CheckoutItemSelection[],
  menu: unknown,
): PricedCheckoutItem[] {
  if (!Array.isArray(menu)) unavailableMenu(restaurantId, 'Phản hồi thực đơn không phải danh sách');

  const menuById = new Map<string, Record<string, unknown>>();
  for (const [index, entry] of menu.entries()) {
    if (!isRecord(entry) || !isNonEmptyString(entry.id) || entry.restaurant_id !== restaurantId
      || typeof entry.is_available !== 'boolean' || entry.is_deleted === true || menuById.has(entry.id)) {
      unavailableMenu(restaurantId, `Dữ liệu món tại vị trí ${index} không hợp lệ hoặc không thuộc nhà hàng`);
    }
    menuById.set(entry.id, entry);
  }

  return items.map((item, index) => {
    const itemId = item.menu_item_id;
    const entry = menuById.get(itemId);
    if (!entry?.is_available) {
      invalidLine('ITEM_UNAVAILABLE', item, index, 'Món này hiện không còn trên thực đơn hoặc đã hết hàng.');
    }
    if (!isNonNegativeInteger(item.quantity) || item.quantity === 0) {
      invalidLine('ITEM_UNAVAILABLE', item, index, 'Số lượng món phải là số nguyên dương.');
    }

    const { name, category_id } = entry;
    if (!isNonEmptyString(name) || (category_id != null && !isNonEmptyString(category_id))) {
      unavailableMenu(restaurantId, `Tên hoặc danh mục của món ${itemId} không hợp lệ`);
    }

    let categoryName: string | undefined;
    if (category_id != null) {
      const category = entry.category;
      if (!isRecord(category) || category.id !== category_id || !isNonEmptyString(category.name)) {
        unavailableMenu(restaurantId, `Không xác định được danh mục của món ${itemId}`);
      }
      categoryName = category.name;
    }

    const basePrice = readPrice(entry.price, restaurantId, itemId);
    const groups = readOptionGroups(entry.options, restaurantId, itemId);
    const modifiers = priceModifiers(item, index, groups);
    const unitPrice = modifiers.reduce((price, modifier) => price + modifier.price, basePrice);
    if (!Number.isSafeInteger(unitPrice)) unavailableMenu(restaurantId, `Đơn giá món ${itemId} vượt giới hạn VND`);

    const lineTotal = unitPrice * item.quantity;
    if (!Number.isSafeInteger(lineTotal)) {
      invalidLine('ITEM_UNAVAILABLE', item, index, 'Thành tiền vượt giới hạn. Vui lòng giảm số lượng món.');
    }

    return {
      menu_item_id: itemId,
      name,
      quantity: item.quantity,
      unit_price: unitPrice,
      line_total: lineTotal,
      selected_modifiers: modifiers,
      ...(category_id == null ? {} : { category_id, category_name: categoryName }),
    };
  });
}
