import java.io.File;
import javax.xml.XMLConstants;
import javax.xml.transform.stream.StreamSource;
import javax.xml.validation.SchemaFactory;

class ValidateBpmn {
    public static void main(String[] args) throws Exception {
        if (args.length == 1 && args[0].equals("--probe")) {
            System.out.println("ValidateBpmn source launch OK");
            return;
        }
        var factory = SchemaFactory.newInstance(XMLConstants.W3C_XML_SCHEMA_NS_URI);
        factory.setProperty(XMLConstants.ACCESS_EXTERNAL_DTD, "");
        factory.setProperty(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "file");
        var validator = factory.newSchema(new File(args[0])).newValidator();
        for (int i = 1; i < args.length; i++) {
            validator.validate(new StreamSource(new File(args[i])));
        }
    }
}
