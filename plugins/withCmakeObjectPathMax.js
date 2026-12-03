const { withGradleProperties } = require('expo/config-plugins');

const propertyKey = 'expo.android.cmakeObjectPathMax';
const propertyValue = '240';

module.exports = function withCmakeObjectPathMax(config) {
  return withGradleProperties(config, (config) => {
    const property = config.modResults.find(
      (item) => item.type === 'property' && item.key === propertyKey,
    );

    if (property) {
      property.value = propertyValue;
    } else {
      config.modResults.push({
        type: 'property',
        key: propertyKey,
        value: propertyValue,
      });
    }

    return config;
  });
};
