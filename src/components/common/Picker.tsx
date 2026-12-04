import React, { Children, isValidElement, useRef, useState } from 'react';
import { Select } from '@base-ui/react/select';
import { Combobox } from '@base-ui/react/combobox';
import { Autocomplete } from '@base-ui/react/autocomplete';
import { Check, ChevronDown, Search } from 'lucide-react';
import { usePickerPortal } from './Dialog';

const positioner = {
  className: 'picker-position',
  // Keep the exit visible while removing the closing menu from keyboard interaction.
  render: (props: React.ComponentPropsWithRef<'div'>, { open }: { open: boolean }) =>
    <div {...props} {...{ inert: open ? undefined : '' }} />,
};

interface PickerProps {
  children: React.ReactNode;
  value?: string | number;
  defaultValue?: string | number;
  onValueChange: (value: string) => void;
  name?: string;
  id?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  searchable?: boolean;
  'aria-label': string;
}
function optionText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return Children.toArray(node)
    .map((item) => (isValidElement(item) ? optionText(item.props.children) : String(item)))
    .join('');
}
export function Picker({
  children,
  value,
  defaultValue,
  onValueChange,
  name,
  id,
  required,
  disabled,
  searchable,
  className = '',
  'aria-label': label,
}: PickerProps) {
  const options = Children.toArray(children).flatMap((item) => {
    if (!isValidElement<React.ComponentProps<'option'>>(item)) return [];
    const text = optionText(item.props.children);
    return [{ value: String(item.props.value ?? text), label: text, disabled: !!item.props.disabled }];
  });
  const [local, setLocal] = useState(String(defaultValue ?? options[0]?.value ?? ''));
  const current = String(value ?? local);
  const byValue = new Map(options.map(option => [option.value, option]));
  const items = [...byValue.keys()];
  const renderLabel = (key: string) => byValue.get(key)?.label ?? key;
  const portal = usePickerPortal();
  const change = (next: string | null) => {
    if (next === null) return;
    if (value === undefined) setLocal(next);
    onValueChange(next);
  };
  const searchInput = useRef<HTMLInputElement>(null);
  const shared = { value: current, onValueChange: change, name, disabled, required, modal: false };
  const trigger = { id, 'aria-label': label, 'data-field': name, className: className ? 'picker-trigger ' + className : 'picker-trigger' };
  const content = (
    <>
      <ChevronDown className="picker-chevron" aria-hidden size={15} />
      <span>{renderLabel(current)}</span>
    </>
  );
  if (searchable)
    return (
      <Combobox.Root {...shared} items={items} itemToStringLabel={renderLabel}>
        <Combobox.Trigger {...trigger}>{content}</Combobox.Trigger>
        <Combobox.Portal className="picker-portal" container={portal}>
          <Combobox.Positioner {...positioner} sideOffset={6}>
            <Combobox.Popup className="picker-popup" initialFocus={searchInput}>
              <div className="picker-search">
                <Search size={15} />
                <Combobox.Input aria-label={'搜索' + label} ref={searchInput} placeholder={'搜索' + label} />
              </div>
              <Combobox.Empty className="picker-empty">没有匹配项</Combobox.Empty>
              <Combobox.List className="picker-list">
                {(key: string) => (
                  <Combobox.Item
                    key={key}
                    value={key}
                    className="picker-item"
                    disabled={byValue.get(key)?.disabled}
                  >
                    <span>{renderLabel(key)}</span>
                    <Combobox.ItemIndicator>
                      <Check size={15} />
                    </Combobox.ItemIndicator>
                  </Combobox.Item>
                )}
              </Combobox.List>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
    );
  return (
    <Select.Root {...shared} items={options}>
      <Select.Trigger {...trigger}>{content}</Select.Trigger>
      <Select.Portal className="picker-portal" container={portal}>
        <Select.Positioner {...positioner} alignItemWithTrigger={false} sideOffset={6}>
          <Select.Popup className="picker-popup">
            <Select.List className="picker-list">
              {options.map((opt) => (
                <Select.Item
                  className="picker-item"
                  key={opt.value}
                  value={opt.value}
                  disabled={opt.disabled}
                >
                  <Select.ItemText>{opt.label}</Select.ItemText>
                  <Select.ItemIndicator>
                    <Check size={15} />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}

type SuggestProps = Pick<
  React.InputHTMLAttributes<HTMLInputElement>,
  'id' | 'name' | 'required' | 'disabled' | 'placeholder' | 'className' | 'maxLength'
> & {
  label: string;
  items: string[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
};
export function SuggestInput({
  label,
  items,
  value,
  defaultValue,
  onValueChange,
  disabled,
  ...input
}: SuggestProps) {
  const portal = usePickerPortal();
  return (
    <Autocomplete.Root
      items={items}
      value={value}
      defaultValue={defaultValue}
      onValueChange={onValueChange}
      disabled={disabled}
    >
      <Autocomplete.Input {...input} aria-label={label} />
      <Autocomplete.Portal className="picker-portal" container={portal}>
        <Autocomplete.Positioner {...positioner} sideOffset={5}>
          <Autocomplete.Popup className="picker-popup">
            <Autocomplete.List className="picker-list">
              {(item: string) => (
                <Autocomplete.Item className="picker-item" key={item} value={item}>
                  {item}
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  );
}
