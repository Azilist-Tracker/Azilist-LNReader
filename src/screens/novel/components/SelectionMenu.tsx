import { Fragment, useState } from 'react';
import { Appbar } from 'react-native-paper';
import Menu from '@components/Menu';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import type { MaterialDesignIconName } from '@type/icon';

export interface SelectionMenuItem {
  title: string;
  icon: MaterialDesignIconName;
  onPress: () => void;
}

export interface SelectionMenuGroup {
  title: string;
  items: SelectionMenuItem[];
}

interface SelectionMenuProps {
  groups: SelectionMenuGroup[];
}

/** The selection bar's menu, for the actions that have no icon of their own. */
const SelectionMenu = ({ groups }: SelectionMenuProps) => {
  const theme = useTheme();
  const [visible, setVisible] = useState(false);

  return (
    <Menu
      visible={visible}
      onDismiss={() => setVisible(false)}
      anchor={
        <Appbar.Action
          icon="dots-vertical"
          accessibilityLabel={getString('common.moreOptions')}
          iconColor={theme.onBackground}
          onPress={() => setVisible(true)}
        />
      }
    >
      {groups.map((group, index) => (
        <Fragment key={group.title}>
          <Menu.Header title={group.title} divided={index > 0} />
          {group.items.map(({ title, icon, onPress }) => (
            <Menu.Item
              key={title}
              title={title}
              icon={icon}
              onPress={() => {
                setVisible(false);
                onPress();
              }}
            />
          ))}
        </Fragment>
      ))}
    </Menu>
  );
};

export default SelectionMenu;
