/* #803 远端 ELF：只读本次输入副本。写入标记后留出明确的撤权和断连窗口。 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

int main(void) {
    char input[64], cwd[128];
    FILE *csv = fopen("input.csv", "r");
    if (!csv || !fgets(input, sizeof input, csv) || !getcwd(cwd, sizeof cwd)) return 2;
    fclose(csv);
    FILE *output = fopen("output.txt", "w");
    if (!output) return 3;
    fprintf(output, "%s:%s:%s", cwd, getenv("TMPDIR"), input);
    if (fclose(output)) return 4;
    if (strncmp(input, "hold", 4) == 0) sleep(24);
    return 0;
}
