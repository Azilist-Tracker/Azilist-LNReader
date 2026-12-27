import { useState } from 'react';
import { Appbar } from 'react-native-paper';
import Menu from '@components/Menu';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';

interface SelectionMenuProps {
  items: { title: string; onPress: () => void }[];
}

/** The selection bar's menu, for the actions that have no icon of their own. */
const SelectionMenu = ({ items }: SelectionMenuProps) => {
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
      {items.map(({ title, onPress }) => (
        <Menu.Item
          key={title}
          title={title}
          onPress={() => {
            setVisible(false);
            onPress();
          }}
        />
      ))}
    </Menu>
  );
};

export default SelectionMenu;
