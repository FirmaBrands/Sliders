/*
  Sliders configuration.
  Live sync runs through a free public MQTT relay (no account, no server to run).
  The display tries these in order and embeds the one that answers into every QR code,
  so all phones in the room land on the same relay.
  Change `namespace` if you fork this and want your rooms isolated from other copies.
*/
window.SLIDERS_CONFIG = {
  namespace: 'sliders-ff0054/v1',
  brokers: [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt',
  ],
};
