const path = require("node:path");
const { tests } = require("@iobroker/testing");
const configMigration = require("./suites/config-migration");
const arrayMerge = require("./suites/array-merge");
const brokenConversions = require("./suites/broken-conversions");

// Run integration tests - See https://github.com/ioBroker/testing for a detailed explanation and further options
tests.integration(path.join(__dirname, ".."), {
    defineAdditionalTests({ suite }) {
        configMigration(suite);
        arrayMerge(suite);
        brokenConversions(suite);
    },
});
